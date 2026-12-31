import { sql, Tx, json } from "./db";
import { check, revoke, enqueue } from "./editor";

import { z } from "zod";
export const rubric = [
  "새로 알게 된 지식",
  "직접 질문보다 큰 발견의 가치",
  "전문성과 정확성",
  "읽기 쉬움",
  "군더더기 없는 설명",
  "지식 간 연결",
  "계속 읽고 싶은가",
];
const normalize = (s: string) =>
  s.normalize("NFKC").toLowerCase().replace(/[\s-]/g, "");
export async function merge(t: Tx, from: string, to: string) {
  check(from !== to, "다른 개념을 선택하세요.");
  const locked =
    await t`select id from concepts where id in (${from},${to}) order by id for update`;
  check(locked.length === 2, "개념 없음");
  await t`update concept_aliases set concept=${to} where concept=${from}`;
  await t`insert into article_concepts select article,${to} from article_concepts where concept=${from} on conflict do nothing`;
  await t`insert into collection_concepts select collection,${to} from collection_concepts where concept=${from} on conflict do nothing`;
  await t`delete from collection_concepts where concept=${from}`;
  await t`insert into concept_relations select ${to},target,relation from concept_relations where origin=${from} and target<>${to} on conflict do nothing`;
  await t`insert into concept_relations select origin,${to},relation from concept_relations where target=${from} and origin<>${to} on conflict do nothing`;
  await t`update concepts set approved=false where id=${to}`;
  await t`delete from concepts where id=${from}`;
}
import { naverAction, naverUrl } from "./naver";
export async function manage(actor: string, f: FormData) {
  const get = (k: string) => String(f.get(k) || "").trim(),
    list = (k: string) => f.getAll(k).map(String).filter(Boolean);
  const id = get("id") || crypto.randomUUID(),
    op = get("op"),
    approved = op.endsWith("Approve"),
    v = Number(get("version"));
  if (["reconcileKakao", "refund", "product"].includes(op))
    throw Error("자체 결제 중지");
  await sql.begin(async (t) => {
    await t`insert into editorial_log(actor,action,target,detail) values(${actor},${op},${id},${json([...f].filter(([k]) => !k.startsWith("$")))}::text::jsonb)`;
    if (op === "trendSettings") {
      const number = (k:string,max:number) => z.coerce.number().int().min(0).max(max).parse(get(k) || "invalid");
      await t`update trend_settings set budget=${number("budget",500)}, weight=${number("weight",100)}, exploration=${number("exploration",100)}`;
      return;
    }
    if (op === "trendGroup") {
      const name=z.string().min(2).max(40).parse(get("name"));
      check(name!=="공통 기준","예약된 그룹 이름입니다.");
      const terms=z.array(z.string().min(1).max(60)).min(1).max(20).parse(
        [...new Set(get("terms").split(/[,\n]/).map(s=>s.trim()).filter(Boolean))]);
      if(get("id")){
        await t`update trend_groups set name=${name},terms=${terms}, enabled=${f.has("enabled")},
          revision=case when terms is distinct from ${terms}::text[] or name<>${name} then gen_random_uuid() else revision end,
          origin='관리자' where id=${z.uuid().parse(id)}`;
      }else await t`insert into trend_groups(name,terms,enabled) values(${name},${terms},${f.has("enabled")})`;
      return;
    }
    if (op === "xrecord") {
      const urls = get("urls").split(/\s+/);
      const posted = new Date(get("posted") + ":00+09:00");
      const [x] =
        await t`select p.* from channel_posts p join editorial_approvals e using(article_id,channel,version) join published w on w.id=p.article_id where p.article_id=${id} and p.version=${v} and p.channel='x' and e.revoked is null and e.snapshot=p.posts and not w.paid for update of p`;
      check(
        x &&
          !x.results.length &&
          get("confirmed") &&
          posted.getTime() <= Date.now() &&
          urls.length === x.posts.length &&
          urls.every((u) => /^https:\/\/x\.com\/\w+\/status\/\d+$/.test(u)) &&
          new Set(urls.map((u) => u.split("/").pop())).size === urls.length,
        "X 승인과 실제 게시물별 URL, 발행일을 확인하세요.",
      );
      check(
        !(
          await t`select 1 from publication_jobs where channel='x' and article_id=${id} and status in ('예약','발행 중','확인 필요')`
        ).length,
        "진행 중인 발행을 먼저 확인하세요.",
      );
      await t`insert into publication_jobs(article_id,version,channel,status,due,result) values(${id},${v},'x','발행',${posted},${json(urls)}::text::jsonb)`;
      await t`update channel_posts set results=${json(urls)}::text::jsonb,posted_at=${posted} where article_id=${id} and channel='x'`;
      return;
    }
    if (op.startsWith("naver")) return naverAction(t, actor, id, v, op, get);
    if (op === "report") {
      const target = get("target");
      check(
        target === "all" ||
          (
            await t`select id from articles where id=${target} union select id from editorial_collections where id=${target}`
          ).length,
        "대상 확인 필요",
      );
      const values = [
        "subscribers",
        "units",
        "renewals",
        "cancellations",
        "fees",
        "settlement",
      ].map((k) => (get(k) === "" ? null : Number(get(k))));
      check(
        values.some((x) => x !== null) &&
          values.every(
            (x, i) =>
              x === null || (Number.isSafeInteger(x) && (i === 5 || x >= 0)),
          ),
        "통계에는 확인된 정수만 입력하세요.",
      );
      await t`insert into studio_reports(period,target,subscribers,units,renewals,cancellations,fees,settlement) values(${get("period") + "-01"},${target},${values[0]},${values[1]},${values[2]},${values[3]},${values[4]},${values[5]}) on conflict(period,target) do update set subscribers=excluded.subscribers,units=excluded.units,renewals=excluded.renewals,cancellations=excluded.cancellations,fees=excluded.fees,settlement=excluded.settlement,updated=now()`;
      return;
    }
    if (op === "merge") return merge(t, id, get("to"));
    if (["concept", "conceptApprove"].includes(op)) {
      const name = get("name"),
        en = get("english");
      check(
        name && en && get("definition") && get("refs"),
        "정의와 참고문헌이 필요합니다.",
      );
      await t`insert into concepts values(${id},${name},${en},${get("definition")},${get("field")},${get("refs")},${approved}) on conflict(id) do update set name=excluded.name,english=excluded.english,definition=excluded.definition,field=excluded.field,refs=excluded.refs,approved=excluded.approved`;
      await t`delete from concept_aliases where concept=${id}`;
      const aliases = new Map(
        [name, en, ...get("aliases").split(",")].map((s) => [
          normalize(s),
          s.trim(),
        ]),
      );
      for (const [term, label] of aliases)
        if (term)
          await t`insert into concept_aliases values(${term},${id},${label})`;
      await t`delete from article_concepts where concept=${id}`;
      for (const a of list("article"))
        await t`insert into article_concepts values(${a},${id})`;
      await t`delete from concept_relations where origin=${id}`;
      for (const [k, s] of f)
        if (k.startsWith("rel-") && String(s).trim())
          await t`insert into concept_relations values(${id},${k.slice(4)},${String(s)})`;
    } else if (["collection", "collectionApprove"].includes(op)) {
      const kind = z
        .enum(["시리즈","특집", "주간", "월간", "보고서", "큐레이션"])
        .parse(get("kind"));
      const ids = [...f.keys()]
        .filter((k) => k.startsWith("rank-") && Number(get(k)) > 0)
        .sort((a, b) => Number(get(a)) - Number(get(b)))
        .map((k) => k.slice(5));
      const paid = f.has("paid");
      check(
        !paid || !["주간", "월간"].includes(kind),
        "연재는 무료로 설정하세요.",
      );
      if (approved) {
        check(
          ids.length >= 2 && f.has("reviewed"),
          "발행 기사 두 편 이상과 구성 검토가 필요합니다.",
        );
        const rows =
          await t`select * from published where id in ${t(ids)} for share`;
        check(
          rows.length === ids.length && rows.some((r) => r.paid) === paid,
          "발행 상태와 무료·유료 구성 확인 필요",
        );
        check(
          !paid || get("notes"),
          "유료 특집에 추가한 독자적 분석을 기록하세요.",
        );
      }
      await t`insert into editorial_collections(id,title,intro,kind,paid,approved,notes) values(${id},${get("title")},${get("intro")},${kind},${paid},${approved},${get("notes")}) on conflict(id) do update set title=excluded.title,intro=excluded.intro,kind=excluded.kind,paid=excluded.paid,approved=excluded.approved,notes=excluded.notes,updated=now()`;
      check(
        !get("cover") || /^\/print-[0-3]\.webp$/.test(get("cover")),
        "등록된 삽화를 선택하세요.",
      );
      const url = get("url") ? naverUrl(get("url")) : null;
      check(!url || get("confirmed"), "네이버 발행을 직접 확인하세요.");
      await t`update editorial_collections set naver_url=${url},teaser=${get("teaser").slice(0, 300)},cover=${get("cover") || "/print-0.webp"} where id=${id}`;
      await t`delete from collection_articles where collection=${id}`;
      await t`delete from collection_concepts where collection=${id}`;
      for (const [i, a] of ids.entries())
        await t`insert into collection_articles values(${id},${a},${i + 1})`;
      for (const c of list("concept"))
        await t`insert into collection_concepts values(${id},${c})`;
    } else if (op === "options") {
      await t`update site_options set sales=false,crawl=${f.has("crawl")},ai_crawl=${f.has("ai")},monthly=${Number(get("monthly"))}`;
    } else if (op === "plan" || op === "schedule") {
      const kind = z.enum(["주간", "월간", "개념"]).parse(get("kind"));
      if (op === "schedule" && f.has("schedule"))
        check(get("date"), "예약 시각을 선택하세요.");
      if (op === "plan")
        await enqueue(
          kind === "개념" ? 10 : 11,
          kind === "개념" ? 10 : 11,
          {
            kind,
            subject: get("subject"),
            article: get("article") || undefined,
          },
          t,
        );
      else
        await t`insert into schedules values(${kind},${get("date") ? new Date(get("date") + ":00+09:00") : null},${get("subject")},${f.has("schedule")}) on conflict(kind) do update set enabled=excluded.enabled,next_at=excluded.next_at,subject=excluded.subject`;
    } else if (op === "dismiss")
      await t`update collection_proposals set status='검토 종료' where id=${id}`;
    else {
      const [a] = await t`select * from articles where id=${id} for update`;
      check(a?.version === v, "원고 버전 확인 필요");
      if (op === "policy") {
        const risk = z
          .enum(["일반", "전문가 검토", "위기·도움"])
          .parse(get("risk"));
        check(
          !(risk === "위기·도움" && f.has("paid")),
          "위기 정보는 무료입니다.",
        );
        await revoke(t, id);
        await t`insert into content_access_policies values(${id},${f.has("paid")},${Number(get("preview"))},${risk}) on conflict(article) do update set paid=excluded.paid,preview=excluded.preview,risk=excluded.risk`;
        await t`update articles set status='검토 대기' where id=${id} and status in ('승인','발행')`;
        await t`delete from channel_posts where article_id=${id}`;
      } else if (op === "expert") {
        check(
          get("reviewer") && get("details") && f.has("confirmed"),
          "감수 확인 필요",
        );
        await t`insert into expert_reviews(article,version,reviewer,details) values(${id},${v},${get("reviewer")},${get("details")})`;
      } else if (op === "rating") {
        const results = Object.fromEntries(
          rubric.map((r, i) => [
            r,
            z.enum(["예", "아니요", "보류"]).parse(get("r" + i)),
          ]),
        );
        await t`insert into editorial_ratings(article,version,ratings) values(${id},${v},${json(results)}::text::jsonb)`;
      } else if (op === "analysis") {
        check(
          f.has("publicData") &&
            f.has("verified") &&
            ["source", "method", "code", "result", "limits"].every((k) =>
              get(k),
            ),
          "출처와 계산을 확인하세요.",
        );
        await t`insert into analysis_records(article,version,source,method,code,result,limits,verified) values(${id},${v},${get("source")},${get("method")},${get("code")},${get("result")},${get("limits")},true)`;
      } else if (op === "correction") {
        check(get("notice"), "정정 내용을 입력하세요.");
        await t`insert into correction_records(article,version,notice) values(${id},${v},${get("notice")})`;
      } else throw Error("지원하지 않는 작업");
    }
    if (get("proposal") && approved)
      await t`update collection_proposals set status='반영' where id=${get("proposal")}`;
  });
}
