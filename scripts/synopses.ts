import { settings, sql } from "../lib/db";
import { findIntro, magazineIndex } from "../lib/japanese-intros";
import { download, feeds, kodansha } from "../lib/manga-feeds";
import { generateIntro } from "../lib/pipeline";
import { publicNote } from "../lib/public-articles";
import { workNotes } from "../lib/releases";

async function collect() {
  if (!(await settings()).enabled) return;
  const releases =
    await sql`select p.id,p.data||jsonb_build_object('workNote',${publicNote}) as article,
 s.title, s.metadata->>'seriesUrl' as url,s.metadata->>'provider' as provider
 from published p join sources s on s.metadata->>'reported'=p.id::text
 where p.published_at<=now() and not p.paid and s.metadata->>'intake'='공식 일정'
 and not coalesce((s.metadata->>'flagged')::boolean,false)
 order by p.published_at desc`;
  let calendar: Promise<string> | undefined;
  let index: Promise<string> | undefined;
  let attempts = 0,
    ready = 0;
  for (const row of releases) {
    if (workNotes(row.article).length) continue;
    const work = row.title.match(/^(.+?)(?:【[0-9]+】|（[０-９0-9]+）)$/u)?.[1];
    const name = row.article.title.match(/^『(.+?)』/)?.[1];
    if (!work || !name) continue;
    const [prior] =
      await sql`select id from agent_runs where input->>'kind'='jp_story' and input->>'work'=${work} and (status in ('검토 대기','반려') or created>=now()-interval '24 hours') limit 1`;
    if (prior) continue;
    if (++attempts > 6) break;
    const cfg = await settings();
    if (!cfg.enabled) return;
    const [run] =
      await sql`insert into agent_runs(stage,status,input) values(5,'실행 중',${sql.json({ kind: "jp_story", work, name, article: row.id })}) returning id`;
    let error = "공식 작품 소개 미확인";
    try {
      await new Promise((r) => setTimeout(r, 800));
      const intro = await findIntro(
        row.provider,
        work,
        row.url,
        () => (index ??= download(magazineIndex)),
        () => (calendar ??= download(feeds[kodansha])),
      );
      if (intro) {
        error = "소개 요약 보류 · API 설정, 사용 한도 또는 응답 확인";
        const summary = await generateIntro(run.id, cfg, work, intro.text);
        await sql`update agent_runs set output=${sql.json({ summary, url: intro.url })},status='검토 대기' where id=${run.id}`;
        ready++;
        continue;
      }
    } catch {
      console.warn("::warning::" + error);
    }
    await sql`update agent_runs set status='보류',error=${error},output=null where id=${run.id}`;
  }
  console.log("한국어 작품 소개 검토 대기", ready);
}
try {
  await collect();
} catch {
  console.error("작품 소개 처리 실패");
  process.exitCode = 1;
} finally {
  await sql.end();
}
