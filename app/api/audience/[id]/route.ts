import {readerRequest} from "../../../../lib/traffic";
import {
  enabled,
  memberCookie,
  optedOut,
  pages,
  pageId,
  sources,
} from "../../../../lib/visitor";
import { member } from "../../../../lib/members";
import { sql } from "../../../../lib/db";
import { naverUrl } from "../../../../lib/naver";
import { z } from "zod";
import { createHash } from "node:crypto";
type Params = { params: Promise<{ id: string }> };
const empty = (status = 204) =>
  new Response(null, {
    status,
    headers: { "Cache-Control": "private,no-store" },
  });
// Keep old links valid. A redirect, unfurl or prefetch never records a click.
export async function GET(_: Request, { params }: Params) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return empty(404);
  const [r] =
    await sql`select n.external_url url from published p join confirmed_naver n on n.article_id=p.id where p.id=${id} and published_at<=now() union all select naver_url from editorial_collections where id=${id} and approved`;
  if (!r?.url) return empty(404);
  return new Response(null, {
    status: 302,
    headers: {
      Location: naverUrl(r.url),
      "Cache-Control": "private,no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}
const base = { nonce: z.uuid() };
const target = { ...base, id: z.uuid(), day: z.iso.date() };
const flag = z.boolean();
const event = z.discriminatedUnion("event", [
  z.strictObject({ ...base, event: z.enum(["memberView", "memberClick"]) }),
  z.strictObject({
    ...target,
    event: z.literal("view"),
    source: z.enum(Object.keys(sources) as (keyof typeof sources)[]),
  }),
  z.strictObject({ ...target, event: z.enum(["outbound", "naver"]) }),
  z.strictObject({
    ...target,
    event: z.literal("engagement"),
    seconds: z.int().min(0).max(86400),
    timed: flag,
    read30: flag,
    measured: flag,
    reach: z.array(z.enum(["25", "50", "75", "90"])).max(4),
  }),
]);
const general = pages.map((_, i) => pageId(i));
export async function POST(req: Request, { params }: Params) {
  const cookie = req.headers.get("cookie") || "";
  if (
    req.headers.get("sec-fetch-site") !== "same-origin" ||
    req.headers.get("x-reader-event")!=="1" ||
    !(await readerRequest(req))
  )
    return empty();
  if ((await params).id !== "event") return empty();
  if (
    !req.headers.get("content-type")?.startsWith("application/json") ||
    Number(req.headers.get("content-length") || 0) > 768
  )
    return empty(400);
  const parsed = event.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return empty(400);
  const e = parsed.data;
  const personal = !("id" in e);
  if (personal ? !enabled(cookie, memberCookie) : optedOut(cookie))
    return empty();
  // Per-delivery deduplication shares only the expiry table with abuse prevention.
  const bucket = "once:" + createHash("sha256").update(e.nonce).digest("hex");
  const uid = personal ? await member().catch(() => null) : null;
  if (personal && !uid) return empty();
  try {
    await sql.begin(async (t) => {
      const [fresh] =
        await t`insert into request_counts values(${bucket},1,now()+interval '2 minutes') on conflict do nothing returning hits`;
      if (!fresh) return;
      if (!("id" in e)) {
        await t`update member_analytics set views=views+${Number(e.event === "memberView")},clicks=clicks+${Number(e.event === "memberClick")} where user_id=${uid!}`;
        return;
      }
      const id = e.id;
      const [allowed] =
        await t`select 1 where ${e.day}::date >= (select (coalesce(traffic_since,magazine_since) at time zone 'Asia/Seoul')::date from settings) and ${e.day}::date between (now() at time zone 'Asia/Seoul')::date-1 and (now() at time zone 'Asia/Seoul')::date and
    (${general.includes(id)} or exists(select from published where id=${id} and not paid and published_at<=now()) or exists(select from editorial_collections where id=${id} and approved and not paid))`;
      if (!allowed) return;
      const g = e.event === "engagement" ? e : null;
      const src = e.event === "view" ? e.source : "";
      await t`insert into audience_daily as a(target,day,views,clicks,outbound,active_seconds,timed,read30,measured,reach25,reach50,reach75,reach90,origins)
   values(${id},${e.day},${+!!src},${+(e.event === "naver")},${+(e.event === "outbound" || e.event === "naver")},${g?.seconds ?? 0},${+!!g?.timed},${+!!g?.read30},${+!!g?.measured},${+!!g?.reach.includes("25")},${+!!g?.reach.includes("50")},${+!!g?.reach.includes("75")},${+!!g?.reach.includes("90")},${JSON.stringify(src ? { [src]: 1 } : {})}::text::jsonb)
   on conflict(target,day) do update set views=a.views+excluded.views,clicks=a.clicks+excluded.clicks,outbound=a.outbound+excluded.outbound,
   active_seconds=a.active_seconds+excluded.active_seconds,timed=a.timed+excluded.timed,read30=a.read30+excluded.read30,measured=a.measured+excluded.measured,
   reach25=a.reach25+excluded.reach25,reach50=a.reach50+excluded.reach50,reach75=a.reach75+excluded.reach75,reach90=a.reach90+excluded.reach90,
   origins=case when excluded.views=0 then a.origins else a.origins||jsonb_build_object(${src}::text,coalesce((a.origins->>${src}::text)::bigint,0)+1) end`;
    });
    return empty();
  } catch {
    return empty(503);
  }
}
