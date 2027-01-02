import {webTime,channelQuota} from "./daily-edition";
import { z } from "zod";
import { review, uniqueX, needsFact } from "./x-policy";
import twitter from "twitter-text";
import {minute,bodyLength} from './magazine';
import { block } from "./model";
import { sql, json, Tx } from "./db";
export const draft = z.object({
  releaseMarket:z.enum(["jp","kr","all"]).nullish(),
  title: z.string().trim().min(1),
  category: z.string().min(1),
  cover: z
    .string()
    .regex(/^\/print-[0-3]\.webp$/)
    .nullable()
    .optional(),
  blocks: z.array(block).min(1),
  refs: z.array(z.object({ id: z.uuid(), location: z.string().min(1) })).min(1),
});
export const check = (ok: unknown, message: string) => {
  if (!ok) throw Error(message);
};
export function xPosts(posts: string[], id: string) {
  check(process.env.SITE_URL, "SITE_URL 설정이 필요합니다.");
  check(
    posts.length && posts.every((p) => p.trim() && twitter.parseTweet(p).valid),
    "X 게시물 길이 또는 형식을 확인하세요.",
  );
  check(
    posts.at(-1)?.includes(process.env.SITE_URL + "/article/" + id),
    "마지막 게시물에 기사 링크가 필요합니다.",
  );
  for (const p of posts) {
    if (p.replace(/https?:\/\/\S+/g, "").trim()) review(p);
  }
  return posts;
}
export async function enqueue(
  stage: number,
  until: number,
  context: Record<string, unknown>,
  t: Tx | typeof sql = sql,
) {
  await t`insert into pipeline_jobs(stage,until_stage,context) values(${stage},${until},${json(context)}::text::jsonb)`;
}
export async function revoke(t: Tx, id: string, channel = "") {
  check(
    !(
      await t`select 1 from publication_jobs where article_id=${id} and status in ('발행 중','확인 필요')`
    ).length,
    "발행 결과를 먼저 확인하세요.",
  );
  await t`update editorial_approvals set revoked=now() where article_id=${id} and revoked is null and (${channel}='' or channel=${channel})`;
  await t`update publication_jobs set status='취소' where article_id=${id} and status='예약' and (${channel}='' or channel=${channel})`;
  if (!channel) await t`delete from published where id=${id}`;
}
export async function save(
  t: Tx,
  input: unknown,
  id?: string,
  version?: number,
  topic?: string,
  status = "검증 중",
) {
  const data = draft.parse(input);
  if (id) {
    const [a] = await t`select * from articles where id=${id} for update`;
    check(a.version === version, "다른 버전이 저장되었습니다. 새로고침하세요.");
    await revoke(t, id);
    await t`delete from channel_posts where article_id=${id}`;
    await t`delete from article_blocks where article_id=${id}`;
    await t`delete from article_citations where article_id=${id}`;
    await t`update articles set title=${data.title},category=${data.category},cover=${data.cover || null},status=${status},version=version+1,updated=now() where id=${id}`;
  } else {
    const [a] =
      await t`insert into articles(topic_id,title,category,cover,status) values(${topic || null},${data.title},${data.category},${data.cover || null},${status}) returning id`;
    id = a.id as string;
  }
  const v = (version || 0) + 1;
  // Persist the version and its ordered children in a single round trip.
  await t`with saved as (
    insert into article_versions(article_id,version,data)
    values(${id},${v},${json(data)}::text::jsonb) returning article_id,data
  ), blocks as (
    insert into article_blocks(article_id,position,block)
    select article_id,ord-1,block from saved,
    lateral jsonb_array_elements(data->'blocks') with ordinality b(block,ord)
  )
  insert into article_citations(article_id,source_id,position,location)
  select article_id,(ref->>'id')::uuid,ord-1,ref->>'location' from saved,
  lateral jsonb_array_elements(data->'refs') with ordinality r(ref,ord)`;
  return { article: id, version: v };
}
export async function snapshot(t: Tx, id: string) {
  const [a] = await t`select id,title,category,cover,
    (select data->>'releaseMarket' from article_versions where article_id=a.id and version=a.version) as "releaseMarket",
    (select jsonb_agg(block order by position) from article_blocks where article_id=a.id) blocks,
    (select jsonb_agg(jsonb_build_object('title',s.title,'doi',s.doi,'pmid',s.pmid,'location',c.location,
      'authors',s.metadata->>'authors','source_url',s.metadata->>'sourceUrl') order by c.position)
    from sources s join article_citations c on s.id=c.source_id where article_id=a.id) refs
    from articles a where id=${id}`;
  const refs: Record<string, string>[] = a.refs || [];
  return {
    ...a,
    blocks: (a.blocks || []) as z.infer<typeof draft>["blocks"],
    refs: refs.map((r) => ({
      title: [r.authors, r.title].filter(Boolean).join(". "),
      location: r.location,
      url: r.source_url
        ? r.source_url
        : r.doi
          ? "https://doi.org/" + encodeURI(r.doi)
          : r.pmid
            ? "https://pubmed.ncbi.nlm.nih.gov/" + r.pmid
            : "",
    })),
  };
}
export async function release(t: Tx, id: string, version: number) {
  const [a] = await t`select * from articles where id=${id} for update`;
  check(
    a.version === version &&
      a.status === "승인" &&
      (
        await t`select 1 from editorial_approvals where article_id=${id} and version=${version} and revoked is null and channel='web'`
      ).length,
    "현재 버전의 승인이 필요합니다.",
  );
  const [verifiedFact]=await t`select result from fact_checks where article_id=${id} and version=${version} order by created desc limit 1`;
  if(verifiedFact?.result.pass!==true){
    const manual=await t`select 1 from editorial_approvals where article_id=${id} and version=${version} and revoked is null and channel='web' and snapshot->>'reviewMode'='manual'`;
    check(!verifiedFact&&manual.length&&await manualEligible(t,id,version,"수동 검토"),"현재 버전의 검증이 필요합니다.");
  }
  const article = await snapshot(t, id);
  if(minute(a.category)){
    const chars=bodyLength(article.blocks)
    check(chars>=300&&chars<=500,"1분 만화학 본문은 참고문헌을 제외하고 300~500자로 조정하세요.")
  }
  check(!(await t`select 1 from collection_articles l join collection_articles prev on l.collection=prev.collection and prev.position<l.position where l.article=${id} and not exists(select from published where id=prev.article and not paid and published_at<=now())`).length,"이전 회차를 먼저 공개하거나 순서를 변경하세요.")
  const [published] =
    await t`insert into published(id,data) values(${id},${json(article)}::text::jsonb) on conflict(id) do update set data=excluded.data returning paid`;
  await t`update articles set status='발행' where id=${id}`;
  if (!published.paid && process.env.SITE_URL && verifiedFact?.result.mode !== "official_calendar") {
    // A draft must never block an otherwise valid web release.
    try {
      await t.savepoint(async (tx) => {
        if (
          (
            await tx`select 1 from x_posts where source=${id} and version=${version}
          union all select 1 from channel_posts where article_id=${id} and version=${version} and channel='x'`
          ).length
        )
          return;
        const title = String(a.title).trim();
        const intro = article.blocks
          .find((b) => b.type === "문단")
          ?.text?.split(/(?<=[.!?。])\s/)[0];
        const link = process.env.SITE_URL + "/article/" + id;
        const body = [
          intro && intro !== title ? intro + "\n\n" + title : "",
          title,
        ].find(
          (b) =>
            b &&
            /[?？]$/.test(b) &&
            !twitter.extractUrls(b).length &&
            twitter.parseTweet(b + "\n\n" + link).valid,
        );
        if (!body) return;
        review(body, true);
        await uniqueX(tx, body);
        const needs = needsFact(body);
        if (
          needs &&
          !(await tx`select 1 from settings where data->>'enabled'='true'`)
            .length
        )
          return;
        const [post] =
          await tx`insert into x_posts(kind,body,subject,source,version,link,needs_check) values('질문형',${body},${title},${id},${version},${link},${needs}) returning id,revision`;
        await tx`insert into x_events select id,'website','articleDraft',to_jsonb(p),now() from x_posts p where id=${post.id}`;
        if (needs)
          await enqueue(
            14,
            14,
            {
              post: post.id,
              revision: post.revision,
              topic: "x:" + post.id + ":" + post.revision,
            },
            tx,
          );
      });
    } catch (error) {
      console.warn(
        "X draft skipped",
        id,
        error instanceof Error ? error.message : "unknown",
      );
    }
  }
}
// Legacy editor saves queued a standalone check in the same transaction.
// Generated drafts and later recheck requests do not have that provenance.
export async function manualEligible(
  t: Tx | typeof sql,
  id: string,
  v: number,
  status: string,
) {
  if (v < 2) return false;
  if((await t`select 1 from articles a join topics t on t.id=a.topic_id where a.id=${id} and t.data ? 'edition'`).length)return false;
  const [last]=await t`select result from fact_checks where article_id=${id} order by version desc,created desc limit 1`;
  if(last?.result.pass===false)return false;
  if (status === "수동 검토") return true;
  if (!["검증 중", "수정 요청", "검토 대기"].includes(status)) return false;
  const [match] =
    await t`select 1 from article_versions av where av.article_id=${id} and av.version=${v} and (
    exists(select from pipeline_jobs j where j.stage=8 and j.until_stage=8 and j.created=av.created
      and j.context=jsonb_build_object('article',av.article_id::text,'version',av.version))
    or exists(select from editorial_approvals e where e.article_id=av.article_id and e.version=av.version
      and e.channel='web' and e.snapshot->>'reviewMode'='manual'))`;
  return !!match;
}

export function canReject(status: string) {
  return ["검토 대기", "수동 검토", "수정 요청"].includes(status);
}

// Only called while the exact version of the parent article is locked.
// Publication, reader and payment records must never be removed by rejection.
async function discardDraft(t: Tx, id: string, topic: string | null) {
  const [protectedRecord] = await t`select 1 from published where id=${id}
    union all select 1 from editorial_approvals where article_id=${id} and revoked is null
    union all select 1 from publication_jobs where article_id=${id}
    union all select 1 from channel_posts where article_id=${id}
      and (results is distinct from '[]'::jsonb or posted_at is not null or external_url is not null or planned_at is not null)
    union all select 1 from x_posts where source=${id}
    union all select 1 from comments where article=${id}
    union all select 1 from product_contents where article=${id}
    union all select 1 from entitlements where article=${id}
    union all select 1 from content_access_policies where article=${id} and paid
    union all select 1 from correction_records where article=${id}
    union all select 1 from pipeline_jobs where (context->>'article'=${id} or context->>'topic'=${topic})
      and status in ('대기','실행 중') limit 1`;
  check(!protectedRecord, "작업 중이거나 승인·발행 기록, 댓글 또는 결제 연결이 있는 원고는 삭제할 수 없습니다.");

  // Retain accounting and daily attempt limits without keeping recoverable drafts.
  await t`with discarded as (
    update pipeline_jobs set context=jsonb_strip_nulls(jsonb_build_object(
      'discarded',true,'editionDay',context->'editionDay','editionIndex',context->'editionIndex')),
      error=null where context->>'article'=${id} returning id
    ) update agent_runs set input=jsonb_strip_nulls(jsonb_build_object(
      'discarded',true,'openai',input->'openai')),output=null,error=null
      where job_id in (select id from discarded)`;
  if (topic) {
    await t`update topics set evaluation=coalesce(evaluation,'{}'::jsonb) ||
      '{"accepted":false,"discarded":true}'::jsonb where id=${topic}`;
  }
  await t`with
    versions as (delete from article_versions where article_id=${id}),
    blocks as (delete from article_blocks where article_id=${id}),
    citations as (delete from article_citations where article_id=${id}),
    claims as (delete from article_claims where article_id=${id}),
    checks as (delete from fact_checks where article_id=${id}),
    reviews as (delete from readability_reviews where article_id=${id}),
    feedback as (delete from editorial_feedback where article_id=${id}),
    approvals as (delete from editorial_approvals where article_id=${id} and revoked is not null),
    posts as (delete from channel_posts where article_id=${id}),
    concepts as (delete from article_concepts where article=${id}),
    series as (delete from collection_articles where article=${id}),
    policies as (delete from content_access_policies where article=${id} and not paid),
    experts as (delete from expert_reviews where article=${id}),
    analyses as (delete from analysis_records where article=${id})
    delete from editorial_ratings where article=${id}`;
  await t`delete from articles where id=${id}`;
}

export async function command(
  id: string,
  v: number,
  op: string,
  actor: string,
  value = "",
  due = "",
  channel = "web",
) {
  check(["web", "x"].includes(channel), "채널 확인 필요");
  await sql.begin(async (t) => {
    const [a] = await t`select * from articles where id=${id} for update`;
    check(a?.version === v, "최신 버전을 다시 열어 주세요.");
    const manual = op === "manualApprove";
    if (manual) {
      check(
        channel === "web" && (await manualEligible(t, id, v, a.status)),
        "직접 수정한 원고만 수동 승인할 수 있습니다.",
      );
      await t`update pipeline_jobs set status='취소',updated=now() where stage=8 and context->>'article'=${id} and context->>'version'=${String(v)} and status='대기'`;
      op = "approve";
    }
    const [policy] =
      await t`select * from content_access_policies where article=${id}`;
    if (channel === "x" || op === "xsave" || op === "xgen")
      check(
        !policy?.paid || op === "cancel",
        "유료 원고는 X에 발행할 수 없습니다.",
      );
    if (op === "approve" && policy?.risk === "전문가 검토")
      check(
        (
          await t`select 1 from expert_reviews where article=${id} and version=${v}`
        ).length,
        "이 버전의 전문가 감수가 필요합니다.",
      );
    const [fact] =
      await t`select result from fact_checks where article_id=${id} and version=${v} order by created desc limit 1`;
    const [x] =
      await t`select * from channel_posts where article_id=${id} and channel='x' and version=${v}`;
    if (
      (op === "approve" ||
        op === "publish" ||
        op === "xgen" ||
        op === "xsave") &&
      fact?.result.sensitive
    )
      check(
        (
          await t`select 1 from expert_reviews where article=${id} and version=${v}`
        ).length,
        "전문가 감수가 필요합니다.",
      );
    if (
      fact?.result.help &&
      policy?.paid &&
      ["approve", "publish"].includes(op)
    )
      throw Error("위기 및 필수 정보는 무료로 공개하세요.");
    const manualPublish =
      op === "publish" &&
      channel === "web" &&
      a.status === "승인" &&
      (
        await t`select 1 from editorial_approvals where article_id=${id} and version=${v} and channel='web' and revoked is null and snapshot->>'reviewMode'='manual'`
      ).length > 0;
    const passed =
      manual ||
      (manualPublish && fact?.result.pass!==false) ||
      (fact?.result.pass && ["검토 대기", "승인", "발행"].includes(a.status));
    if (op === "approve") {
      check(passed, "최종 원고 팩트체크 통과가 필요합니다.");
      if (channel === "web")
        check(manual || a.status === "검토 대기", "승인 상태를 확인하세요.");
      else {
        check(x && !x.results.length, "X 초안을 확인하세요.");
        if (
          x.posts.some((p: string) =>
            needsFact(p.replace(/https?:\/\/\S+/g, "")),
          )
        ) {
          const [r] =
            await t`select output,status from agent_runs where stage=14 and input->'context'->>'legacy'=${x.revision} order by created desc limit 1`;
          check(
            r?.status === "완료" && r.output?.pass,
            "현재 X 문구의 팩트체크가 필요합니다. 실행 기록을 확인하세요.",
          );
        }
      }
      await t`insert into editorial_approvals(article_id,version,channel,actor,snapshot) values(${id},${v},${channel},${actor},${json(channel === "web" ? { ...(await snapshot(t, id)), reviewMode: manual ? "manual" : "ai" } : xPosts(x.posts, id))}::text::jsonb)`;
      if (channel === "web")
        await t`update articles set status='승인' where id=${id}`;
    } else if (op === "publish") {
      check(
        passed &&
          (channel === "web"
            ? a.status === "승인"
            : a.status === "발행" && x && x.results.length < x.posts.length),
        "웹 발행 및 승인 상태를 확인하세요.",
      );
      check(
        (
          await t`select 1 from editorial_approvals where article_id=${id} and version=${v} and channel=${channel} and revoked is null`
        ).length,
        "별도 승인이 필요합니다.",
      );
      const when = channel==="web"?await webTime(t,due):due ? new Date(due + ":00+09:00") : new Date();
      if(channel==="x")await channelQuota(t,"x",when,id);
      const now = channel === "web" && !due;
      await t`insert into publication_jobs(article_id,version,channel,due,status) values(${id},${v},${channel},${when},${now ? "발행" : "예약"})`;
      if (now) await release(t, id, v);
    } else if (op === "cancel") {
      await revoke(t, id, channel);
      if (channel === "web") await t`delete from published where id=${id}`;
      if (channel === "web")
        await t`update articles set status='검토 대기' where id=${id} and status in ('승인','발행')`;
    } else if (op === "rejectDelete") {
      check(channel === "web" && canReject(a.status), "현재 검토 중인 원고만 반려할 수 있습니다.");
      await discardDraft(t, id, a.topic_id);
    } else if (op === "revise" || op === "verify") {
      await revoke(t, id);
      await t`update articles set status=${op === "revise" ? "수정 요청" : "검증 중"} where id=${id}`;
      if (value)
        await t`insert into editorial_feedback(article_id,version,body) values(${id},${v},${value})`;
      await enqueue(
        op === "revise" ? 6 : 8,
        8,
        { article: id, version: v, topic: a.topic_id, feedback: value },
        t,
      );
    } else if (op === "xgen" || op === "xsave") {
      check(
        passed && !x?.results.length,
        "검증 결과 및 기존 발행 기록을 확인하세요.",
      );
      await revoke(t, id, "x");
      if (op === "xgen") await enqueue(9, 9, { article: id, version: v }, t);
      else
        await storePosts(
          t,
          id,
          v,
          value.split(/\n---\n/).map((p) => p.trim()),
        );
    } else throw Error("지원하지 않는 작업입니다.");
  });
}
export async function storePosts(
  t: Tx,
  id: string,
  v: number,
  posts: string[],
) {
  xPosts(posts, id);
  const [a] = await t`select * from articles where id=${id} for update`;
  check(
    a.version === v && ["검토 대기", "승인", "발행"].includes(a.status),
    "원고가 변경되었습니다.",
  );
  for (const post of posts) await uniqueX(t, post, undefined, id);
  await revoke(t, id, "x");
  const changed =
    await t`insert into channel_posts(article_id,channel,version,posts) values(${id},'x',${v},${json(posts)}::text::jsonb) on conflict(article_id,channel) do update set posts=excluded.posts,revision=gen_random_uuid() where channel_posts.results='[]' returning article_id,revision`;
  check(changed.length, "이미 발행한 게시물이 있습니다.");
  if (posts.some((p) => needsFact(p.replace(/https?:\/\/\S+/g, ""))))
    await enqueue(
      14,
      14,
      { legacy: changed[0].revision, topic: "x:" + changed[0].revision },
      t,
    );
}
// Ambiguous network failures require an explicit operator check before another send.
export async function reconcile(jobId: string, remoteId: string) {
  await sql.begin(async (t) => {
    const [job] =
      await t`select * from publication_jobs where id=${jobId} and status='확인 필요' for update`;
    check(job, "확인할 발행 기록이 없습니다.");
    if (job.channel === "web") {
      const [live] =
        await t`select id from published where id=${job.article_id}`;
      await t`update publication_jobs set status=${live ? "발행" : "실패"},error=null where id=${jobId}`;
      return;
    }
    const [x] =
      await t`select * from channel_posts where article_id=${job.article_id} and channel='x' for update`;
    const urls: string[] = x.results;
    if (remoteId) {
      check(
        /^\d+$/.test(remoteId) && urls.length < x.posts.length,
        "게시물 ID를 확인하세요.",
      );
      const url = "https://x.com/i/status/" + remoteId;
      check(!urls.includes(url), "이미 저장된 게시물입니다.");
      urls.push(url);
      await t`update channel_posts set posted_at=now(),results=${json(urls)}::text::jsonb where article_id=${job.article_id} and channel='x'`;
    }
    await t`update publication_jobs set result=${json(urls)}::text::jsonb,status=${urls.length === x.posts.length ? "발행" : "실패"},error='운영자 확인' where id=${jobId}`;
  });
}

// Metadata and text refreshes bypass the block editor. Apply the same release barrier.
export async function invalidateReferences(t: Tx, sourceId: string) {
  const affected =
    await t`select a.id from articles a join article_citations c on c.article_id=a.id where c.source_id=${sourceId} and a.status<>'반려' order by a.id for update of a`;
  for (const { id } of affected) {
    await revoke(t, id);
    await t`delete from channel_posts where article_id=${id}`;
    await t`update articles set status='수정 요청',version=version+1,updated=now() where id=${id}`;
    await t`insert into article_versions(article_id,version,data) select article_id,version+1,data from article_versions where article_id=${id} order by version desc limit 1`;
    await t`insert into editorial_feedback(article_id,version,body) select id,version,'참고자료 변경 · 재검증 필요' from articles where id=${id}`;
  }
}

export async function rerun(runId: string) {
  await sql.begin(async (t) => {
    const [r] =
      await t`select r.*,j.until_stage from agent_runs r join pipeline_jobs j on j.id=r.job_id where r.created>=(select magazine_since from settings) and r.id=${runId}`;
    check(r && r.status !== "실행 중", "완료된 단계가 아닙니다.");
    check(!r.input?.discarded, "반려해 삭제된 원고는 재실행할 수 없습니다.");
    const c = r.input.context;
    delete c.retries;
    if (r.stage >= 3 && r.stage <= 8) {
      const [a] = c.article
        ? await t`select * from articles where id=${c.article} for update`
        : c.topic
          ? await t`select * from articles where topic_id=${c.topic} for update`
          : [];
      if (a) {
        check(
          !["승인", "발행", "반려"].includes(a.status),
          "먼저 원고 화면에서 승인을 취소하거나 수정 요청하세요.",
        );
        c.article = a.id;
        c.version = a.version;
        if (r.stage === 8)
          await t`update articles set status='검증 중' where id=${a.id}`;
      }
    }
    await enqueue(r.stage, r.until_stage, c, t);
  });
}
