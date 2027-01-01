import { sql } from "./db";
import { z } from "zod";
export const https = z
  .url({ protocol: /^https$/ })
  .refine((v) => !new URL(v).username && !new URL(v).password);
export const record = z.object({
  provider: z.string().min(1),
  title: z.string().min(1).max(500),
  authors: z.string(),
  date: z.string(),
  sourceUrl: https,
  rights: z.string().min(1),
  note: z.string().max(1500),
  doi: z.string().optional(),
});
export async function register(input: unknown) {
  return storeRecord(input);
}
export async function storeRecord(input: unknown, automatic?: {kind: "공식 일정" | "취재 후보"; seriesUrl?:string}) {
  const { title, rights, note, doi, ...metadata } = record.parse(input);
  return sql.begin(async (t) => {
    const [s] =
      await t`insert into sources(title,doi,metadata) values(${title},${doi || null},${t.json({ ...metadata, ...(automatic ? {intake:automatic.kind,seriesUrl:automatic.seriesUrl||"", reviewed:false} : {reviewed: !!note}) })}) on conflict do nothing returning id`;
    if (!s) return;
    await t`insert into source_documents(source_id,access,sections,rights) values(${s.id},${note ? "일부 본문 확보" : "원문 접근 불가"},${t.json(note ? [{ heading: automatic ? "공식 일정 서지 대조" : "편집자 확인 메모", text: note }] : [])},${rights})`;
    return String(s.id);
  });
}
export const adapters = {
  Crossref: async (query: string, limit: number) => {
    const url = new URL("https://api.crossref.org/works");
    url.search = new URLSearchParams({
      "query.bibliographic": query,
      rows: String(Math.min(50, limit)),
      select: "DOI,title,author,published,URL",
    }).toString();
    const res = await fetch(url, {
      headers: { "User-Agent": "MANAZASHI/1.0 (https://yuutsu.vercel.app)" },
      signal: AbortSignal.timeout(15000),
      redirect: "error",
    });
    if (!res.ok) throw Error("HTTP " + res.status);
    const items = (await res.json()).message.items;
    return items
      .filter((r: any) => r.title?.[0] && r.DOI)
      .map((r: any) => ({
        provider: "Crossref",
        title: r.title[0],
        doi: r.DOI,
        sourceUrl: "https://doi.org/" + r.DOI,
        authors:
          r.author
            ?.map((x: any) => [x.given, x.family].filter(Boolean).join(" "))
            .join(", ") || "",
        date: r.published?.["date-parts"]?.[0]?.join("-") || "",
        rights: "서지정보만 · 원문 이용 조건 미확인",
        note: "",
      }));
  },
};
export async function collect(query: string, limit: number) {
  const ids: string[] = [];
  for (const [provider, search] of Object.entries(adapters)) {
    let error = null,
      n = 0;
    try {
      for (const item of await search(query, limit)) {
        if (!record.safeParse(item).success) continue;
        const id = await register(item);
        if (id) {
          ids.push(id);
          n++;
        }
      }
    } catch (e) {
      error =
        e instanceof Error && /^HTTP \d+$/.test(e.message)
          ? e.message
          : "연결 또는 응답 형식 확인 필요";
    }
    await sql`insert into source_health(provider,last_ok,error,imported) values(${provider},${error ? null : new Date()},${error},${n}) on conflict(provider) do update set imported=excluded.imported,last_ok=coalesce(excluded.last_ok,source_health.last_ok),attempted=now(),error=excluded.error`;
  }
  return ids;
}
export async function acquire(id: string) {
  const [r] =
    await sql`select access from source_documents where source_id=${id}`;
  return { access: r?.access, warnings: [] as string[] };
}

// Insert each publisher's bibliography and its rights notices in one statement.
export async function storeCalendar(items:import("./manga-feeds").Lead[]){
 const rows=items.map(item=>{
 const {title,rights,authors,date,provider,sourceUrl}=record.parse(item)
 return {title,rights,metadata:{authors,date,provider,sourceUrl,seriesUrl:item.release?.seriesUrl||"",intake:item.release?"공식 일정":"취재 후보",reviewed:false}}
 })
 if(!rows.length)return 0
 const result=await sql`with input as (
 select distinct on (metadata->>'sourceUrl') * from jsonb_to_recordset(${sql.json(rows)}::jsonb) as x(title text, metadata jsonb, rights text)
 ), saved as (
 insert into sources(title,metadata) select title,metadata from input on conflict do nothing returning id,metadata
 )
 insert into source_documents(source_id,access,sections,rights)
 select s.id,'원문 접근 불가','[]'::jsonb,i.rights from saved s join input i on (s.metadata->>'sourceUrl')=(i.metadata->>'sourceUrl') returning source_id`
 return result.length
}
