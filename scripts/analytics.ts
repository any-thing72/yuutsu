import { sql } from "../lib/db";
import { importAudience } from "../lib/google-audience";
import { refreshTrends } from "../lib/naver-trends";
try {
  await importAudience().catch(() =>
    console.warn("Google 분석 인증 또는 연결 실패"),
  );
  await refreshTrends(true);
  const [s] = await sql`select state,checked_at from trend_settings`;
  console.log("NAVER 검색어 트렌드", s.state, s.checked_at);
  if (s.state && !["완료", "인증정보 없음"].includes(s.state))
    process.exitCode = 1;
} finally {
  await sql.end();
}
