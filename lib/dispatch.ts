import { xToken } from "./x-oauth";
import { pendingPackages } from "./package";
import { sql, settings, json } from "./db";
import { release, check, xPosts, enqueue } from "./editor";
import { failure, step } from "./pipeline";
import { autoBrief, currentX, finalText, logX } from "./x";
async function send(
  text: string,
  token: string,
  setUncertain: (v: boolean) => void,
  last?: string,
) {
  const r = await fetch("https://api.x.com/2/tweets", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    body: json({
      text,
      ...(last ? { reply: { in_reply_to_tweet_id: last } } : {}),
    }),
    signal: AbortSignal.timeout(20000),
    redirect: "error",
  });
  if (!r.ok) {
    setUncertain(r.status >= 500 || r.status === 408);
    throw Error("X HTTP " + r.status + " " + (await r.text()).slice(0, 350));
  }
  const data = await r.json();
  check(/^\d+$/.test(data.data?.id), "X 결과 ID 확인 필요");
  return "https://x.com/i/status/" + data.data.id;
}
export async function dispatch(xOnly = false, only?: string) {
  const [job] =
    await sql`update publication_jobs set status='발행 중',started_at=now() where id=(select id from publication_jobs where (${only ?? null}::uuid is null or id=${only ?? null}::uuid) and channel in ('web','x') and (channel='x' or not ${xOnly}::boolean) and (channel='web' or ${process.env.X_ENABLED === "1"}::boolean) and due<=now() and status='예약' order by due limit 1 for update skip locked) returning *`;
  if (!job) return false;
  let uncertain = false;
  const id = job.article_id;
  try {
    if (job.channel === "web") {
      await sql.begin(async (t) => {
        await release(t, id, job.version);
        await t`update publication_jobs set status='발행' where id=${job.id}`;
      });
    } else {
      const [x] =
        await sql`select p.* from channel_posts p join editorial_approvals a using(article_id,version,channel) join published w on w.id=p.article_id where not w.paid and p.article_id=${id} and p.channel='x' and p.version=${job.version} and a.revoked is null and a.snapshot=p.posts`;
      check(x, "현재 버전의 웹 발행과 X 승인이 필요합니다.");
      const token = await xToken();
      const posts = xPosts(x.posts, id),
        urls: string[] = x.results;
      for (const text of posts.slice(urls.length)) {
        const last = urls.at(-1)?.split("/").at(-1);
        uncertain = true;
        urls.push(
          await send(
            text,
            token!,
            (v) => {
              uncertain = v;
            },
            last,
          ),
        );
        await sql.begin(async (t) => {
          await t`update channel_posts set posted_at=now(),results=${json(urls)}::text::jsonb where article_id=${id} and channel='x'`;
          await t`update publication_jobs set result=${json(urls)}::text::jsonb where id=${job.id}`;
        });
        uncertain = false;
      }
      await sql`update publication_jobs set status='발행' where id=${job.id}`;
    }
  } catch (e) {
    await sql`update publication_jobs set status=${uncertain ? "확인 필요" : "실패"},error=${failure(e)} where id=${job.id}`;
  }
  return true;
}
export async function tick(xOnly = false) {
  const lock = await sql.reserve();
  try {
    const [r] = await lock`select pg_try_advisory_lock(24992) ok`;
    if (!r.ok) return;
    if (xOnly) {
      if (process.env.X_ENABLED !== "1") return;
      await sql`update publication_jobs set status='확인 필요',error='워커 중단' where channel='x' and status='발행 중' and (started_at is null or started_at<now()-interval '10 minutes')`;
      await sql`update x_posts set state='확인 필요',failure='전송 중 워커 중단' where state='발행 중' and updated<now()-interval '10 minutes'`;
      while (await dispatchNote()) {}
      while (await dispatch(true)) {}
      return;
    }
    await sql`update agent_runs set status='실패',error='워커 중단' where status='실행 중'`;
    await sql`update pipeline_jobs set status='실패',error='워커 중단' where status='실행 중'`;
    await sql`update publication_jobs set status='확인 필요',error='워커 중단' where status='발행 중' and (started_at is null or started_at<now()-interval '10 minutes')`;

    await sql`update x_posts set state='확인 필요',failure='전송 중 워커 중단' where state='발행 중' and updated<now()-interval '10 minutes'`;
    const cfg = await settings();
    if (cfg.enabled && process.env.OPENAI_API_KEY) await autoBrief();
    while (await dispatchNote()) {}
    if (cfg.enabled && process.env.OPENAI_API_KEY)
      await sql.begin(async (t) => {
        const changed =
          await t`update settings set last_run=now() where (last_run is null or last_run<=now()-${cfg.hours}*interval '1 hour') and not exists(select 1 from pipeline_jobs where status='대기') and (select count(*) from article_versions where version=1 and not exists(select from content_access_policies where article=article_versions.article_id and paid) and created>=date_trunc('day',now(),'Asia/Seoul'))<${cfg.daily} returning id`;
        if (changed.length) {
          await enqueue(0, 1, { draftAfterCollection: true }, t);
        }
      });
    if (cfg.enabled && process.env.OPENAI_API_KEY)
      await sql.begin(async (t) => {
        const [due] =
          await t`select * from schedules where enabled and next_at<=now() and not exists(select from pipeline_jobs where status='대기') order by next_at limit 1 for update skip locked`;
        if (due) {
          await enqueue(11, 11, { kind: due.kind, subject: due.subject }, t);
          await t`update schedules set next_at=greatest(next_at,now())+case when kind='월간' then interval '1 month' else interval '7 days' end where kind=${due.kind}`;
        }
      });
    await pendingPackages();
    const failed: number[] = [];
    for (let i = 0; i < 32; i++) {
      while (await dispatch()) {}
      if (!(await step((stage) => failed.push(stage)))) break;
    }
    if (failed.length)
      throw Error(
        "편집국 실행 기록에서 실패 원인을 확인하세요. 단계 " +
          failed.join(", "),
      );
  } finally {
    await lock`select pg_advisory_unlock(24992)`;
    lock.release();
  }
}

export async function dispatchNote(only?: string) {
  if (process.env.X_ENABLED !== "1") return false;
  const [p] =
    await sql`update x_posts set state='발행 중',updated=now() where id=(select id from x_posts where state='예약' and due<=now() and (${only ?? null}::uuid is null or id=${only ?? null}::uuid) order by due limit 1 for update skip locked) returning *`;
  if (!p) return false;
  let uncertain = false;
  try {
    check(
      p.approval?.text === finalText(p) && p.approval?.revision === p.revision,
      "승인한 문구와 일치하지 않습니다.",
    );
    await sql.begin((t) => currentX(t, p));
    const token = await xToken();
    uncertain = true;
    const url = await send(finalText(p), token!, (v) => {
      uncertain = v;
    });
    await sql.begin(async (t) => {
      await t`update x_posts set url=${url},state='발행',posted=now(),updated=now() where id=${p.id}`;
      await logX(t, p.id, "worker", "발행");
    });
  } catch (e) {
    await sql.begin(async (t) => {
      await t`update x_posts set state=${uncertain ? "확인 필요" : "실패"},failure=${failure(e)},updated=now() where id=${p.id}`;
      await logX(t, p.id, "worker", "발행 오류");
    });
  }
  return true;
}
