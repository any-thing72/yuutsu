import { save } from "../lib/editor";
import { sql, json, settings } from "../lib/db";
import { step, recoverInterrupted } from "../lib/pipeline";
const lock = await sql.reserve();
try {
  const mode = process.argv[2];
  if (
    ![
      "library",
      "draft",
      "verify",
      "revision",
      "x-check",
      "candidates",
      "resume",
    ].includes(mode)
  )
    throw Error(
      "Specify library, draft, verify, revision, x-check, candidates or resume",
    );
  const [held] = await lock`select pg_try_advisory_lock(24992) ok`;
  if (!held.ok) throw Error("워커가 실행 중입니다.");
  const cfg = await settings();
  const draft = mode === "draft";
  const verify = mode === "verify";
  const revision = mode === "revision";
  if (
    (draft ||
      verify ||
      revision ||
      mode === "x-check" ||
      mode === "candidates" ||
      mode === "resume") &&
    (!cfg.enabled || !process.env.OPENAI_API_KEY)
  )
    throw Error("자동화와 API 키 확인 필요");
  if (mode === "x-check") {
    const [job] = await sql`select j.id from pipeline_jobs j join x_posts p
      on j.context->>'post'=p.id::text and j.context->>'revision'=p.revision::text
      where j.id=${process.env.ARTICLE_ID || ""}::uuid and j.stage=14 and j.until_stage=14
      and j.status='대기' and p.needs_check and p.evidence is null and p.state='검토 대기'`;
    if (!job) throw Error("현재 버전의 대기 중인 X 검증 작업이 없습니다.");
    while (await step(undefined,job.id)) {}
    const [result] = await sql`select status from pipeline_jobs where id=${job.id}`;
    console.log("X fact check",result.status);
    if (result.status !== "완료") process.exitCode = 1;
  } else if (mode === "candidates") {
    await recoverInterrupted(true);
    // Only process existing candidate requests. Never run publication dispatch.
    const rows =
      await sql`select id from pipeline_jobs where stage=13 and until_stage=13 and status='대기' order by created limit 10`;
    for (const row of rows) {
      while (await step(() => {
        process.exitCode = 1;
      }, row.id)) {}
      const [job] =
        await sql`select status from pipeline_jobs where id=${row.id}`;
      console.log("X candidates", job.status);
    }
  } else {
    const replacement = draft && process.env.ARTICLE_ID || null;
    if (replacement && !(await sql`select from articles where id=${replacement} and status='반려'`).length)
      throw Error("반려된 교체 대상이 없습니다.");
    if (
      draft &&
      (
        await sql`select count(*) from article_versions v where version=1 and not exists(select from publication_jobs pj where pj.article_id=v.article_id and pj.version=1 and pj.result->>'mode'='official_calendar') and article_id is distinct from ${replacement} and not exists(select from content_access_policies c where c.article=v.article_id and paid) and created>=date_trunc('day',now(),'Asia/Seoul') having count(*)>=${cfg.daily}`
      ).length
    )
      throw Error("오늘 신규 기사 한도에 도달했습니다.");
    const [target] = verify
      ? await sql`select id,version from articles where id=${process.env.ARTICLE_ID || ""}::uuid and status='검증 중'`
      : [];
    if (verify && !target) throw Error("검증 중인 기사 ID 필요");
    const [job] =
      mode === "resume"
        ? await sql`update pipeline_jobs j set status='대기',updated=now()
          where j.id=${process.env.ARTICLE_ID || ""}::uuid and (j.status='수정 대기' or (j.status='실패' and j.stage=6
            and j.context->>'numberRetry'='true' and j.error like '가독성 재편집에서도 수치가 달라%'))
          and ((j.stage=13 and j.until_stage=13) or
              (j.stage=6 and j.until_stage=8 and exists(
                select from articles a where a.id::text=j.context->>'article'
                and a.version::text=j.context->>'version' and a.status in ('가독성 편집 중','수정 요청')
                and not exists(select from published p where p.id=a.id)
                and not exists(select from editorial_approvals e where e.article_id=a.id and revoked is null)
              ))) returning j.id`
        : revision
          ? await sql.begin(async (t) => {
              const [item] =
                await t`select j.id,j.context from pipeline_jobs j join articles a on j.context->>'article'=a.id::text
       where j.id=${process.env.ARTICLE_ID || ""}::uuid and j.status='수정 대기' and j.stage=8 and j.until_stage=8
       and a.status='수정 요청' and a.version=(j.context->>'version')::int
       and not exists(select 1 from published where id=a.id)
       and not exists(select 1 from editorial_approvals where article_id=a.id and revoked is null)
       for update of j,a`;
              if (!item)
                throw Error("수정 대기 작업과 원고 버전을 확인하세요.");
              const ctx = item.context;
              const result = await save(
                t,
                ctx.revisionDraft,
                ctx.article,
                ctx.version,
              );
              await t`update pipeline_jobs set status='대기',context=${json(result)}::text::jsonb,updated=now() where id=${item.id}`;
              return [item];
            })
          : await sql`insert into pipeline_jobs(stage,until_stage,context) values(${verify ? 8 : draft ? 2 : 0},${draft || verify ? 8 : 1},${json(verify ? { article: target.id, version: target.version } : { library: draft, replacement: replacement || undefined })}::text::jsonb) returning id`;
    if (!job) throw Error("재개할 비공개 작업과 버전을 확인하세요.");
    for (let i = 0; i < (draft ? 48 : 18); i++) {
      if (!(await step(undefined, job.id))) break;
      const [j] =
        await sql`select stage,status from pipeline_jobs where id=${job.id}`;
      console.log("Stage", j.stage, j.status);
      if (j.status !== "대기") {
        if (!["완료", "근거 부족", "선정 제외"].includes(j.status))
          process.exitCode = 1;
        break;
      }
    }
  }
} finally {
  await lock`select pg_advisory_unlock(24992)`;
  lock.release();
  await sql.end();
}
