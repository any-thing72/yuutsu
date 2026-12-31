import { z } from "zod";
import { https } from "./sources";
import { sql } from "./db";
// Only a configured search provider receives a title. Do not fetch or copy result files.
export async function findPress(id: string) {
  const endpoint = https.parse(process.env.SEARCH_ENDPOINT);
  const [a] = await sql`select title,version from articles where id=${id}`;
  const origins = pressOrigins();
  if (!origins.length) throw Error("공식 이미지 출처 설정 필요");
  const query = new URL(endpoint);
  query.searchParams.set(
    "q",
    a.title +
      " 公式 書影 キービジュアル プレスリリース " +
      origins.map((o) => "site:" + new URL(o).hostname).join(" OR "),
  );
  const response = await fetch(query, {
    redirect: "error",
    signal: AbortSignal.timeout(12000),
    headers: process.env.SEARCH_TOKEN
      ? { Authorization: "Bearer " + process.env.SEARCH_TOKEN }
      : {},
  });
  if (!response.ok) throw Error("검색 연결 확인 필요");
  const results = z
    .array(z.object({ title: z.string(), url: https, image: https.optional() }))
    .max(20)
    .parse(await response.json());
  for (const row of results) {
    if (!origins.includes(new URL(row.url).origin)) continue;
    const image =
      row.image ||
      (/\.(jpe?g|png|webp)$/i.test(new URL(row.url).pathname) ? row.url : null);
    if (!image || !origins.includes(new URL(image).origin)) continue;
    await sql`insert into press_images(article,version,kind,original,page,work,credit,terms) values(${id},${a.version},'공식 이미지 후보',${image},${row.url},${row.title},'미확인','검토 필요') on conflict do nothing`;
  }
}
export function pressOrigins() {
  return (process.env.PRESS_ORIGINS || "")
    .split(",")
    .map((x) => x.trim())
    .filter((x) => https.safeParse(x).success)
    .map((x) => new URL(x).origin);
}
