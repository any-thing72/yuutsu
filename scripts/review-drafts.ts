// Production inbox only. Never import dispatch, publication or X workers here.
import { sql, settings } from "../lib/db";
import { libraryIds, recoverInterrupted, step } from "../lib/pipeline";
import { queueEdition } from "../lib/daily-edition";

async function review() {
  const verifyOnly = process.env.VERIFY_ONLY === "1";
  if (verifyOnly) console.log("검증 대기열만 처리합니다. 신규 제작은 건너뜁니다.");
  const cfg = await settings();
  if (!cfg.enabled) return;
  if (
    !process.env.OPENAI_API_KEY ||
    !JSON.parse(process.env.MODEL_RATES || "{}")[cfg.model]
  )
    throw Error("AI 설정 확인 필요");
  const lock = await sql.reserve();
  try {
    const [held] = await lock`select pg_try_advisory_lock(24992) ok`;
    if (!held.ok) return;
    if (!verifyOnly) await recoverInterrupted(false, true);
    let passed = 0;
    let needsRevision = 0;
    for (let batch = 0; batch < 10; batch++) {
      if (!(await settings()).enabled) break;
      const [job] = await sql`select id from pipeline_jobs
        where status='대기' and created>=(select magazine_since from settings)
        and until_stage between 0 and 8 and (stage between 0 and 8 or stage=15)
        and (not ${verifyOnly} or (stage=8 and until_stage=8))
        order by created limit 1`;
      if (!job) {
        if (verifyOnly) break;
        const [s] =
          await sql`select last_run>now()-coalesce((data->>'hours')::int,24)*interval '1 hour'
          and (coalesce((data->>'hours')::int,24)<>24 or last_run>=date_trunc('day',now(),'Asia/Seoul')) collected from settings`;
        if (s.collected && !(await libraryIds(1, true)).length) {
          console.log("제작 보류 · 집필 가능한 미사용 자료 없음");
          break;
        }
        if (!(await queueEdition())) break;
        continue;
      }
      while (
        await step(() => {
          process.exitCode = 1;
        }, job.id)
      ) {}
      const [result] =
        await sql`select status,stage,context->>'version' as version from pipeline_jobs where id=${job.id}`;
      console.log("Draft stage", result.stage, result.status, "version", result.version ?? "-");
      if (result.stage === 8 && result.status === "완료") passed++;
      if (result.status === "검증 실패") {
        needsRevision++;
        console.warn(
          `::warning::검증 미통과 · 원고 v${result.version}의 수정 요청을 편집국에서 확인하세요. 승인 및 발행은 차단됩니다.`,
        );
      }
    }
    if (verifyOnly && !passed && !needsRevision) console.log("검증 완료된 원고 없음");
    if (passed || needsRevision)
      console.log(`::notice::검토 대기 ${passed}편 · 수정 요청 ${needsRevision}편 · 발행은 별도 승인 필요`);
  } finally {
    await lock`select pg_advisory_unlock(24992)`;
    lock.release();
  }
}
try {
  await review();
} finally {
  await sql.end();
}
