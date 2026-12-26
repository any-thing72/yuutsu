import { sql } from "../../../../lib/db";
import { identify } from "../../../../lib/auth";
import { naverUrl } from "../../../../lib/naver";
import { z } from "zod";
type Params = { params: Promise<{ id: string }> };
async function track(req: Request, { params }: Params, click: boolean) {
  const { id } = await params;
  const missing = () => new Response(null, { status: 404 });
  if (
    !z.uuid().safeParse(id).success ||
    (!click && req.headers.get("sec-fetch-site") !== "same-origin")
  )
    return missing();
  const [r] =
    await sql`select n.external_url url from published p left join confirmed_naver n on n.article_id=p.id where p.id=${id} and published_at<=now() union all select naver_url from editorial_collections where id=${id} and approved`;
  if (!r || (click && !r.url)) return missing();
  const url = click ? naverUrl(r.url) : "";
  if (!(await identify()))
    await sql`insert into audience_daily(target,views,clicks) values(${id},${click ? 0 : 1},${click ? 1 : 0}) on conflict(target,day) do update set views=audience_daily.views+excluded.views,clicks=audience_daily.clicks+excluded.clicks`;
  return click
    ? new Response(null, {
        status: 302,
        headers: { Location: url, "Cache-Control": "private,no-store" },
      })
    : new Response(null, { status: 204 });
}
export const GET = (req: Request, p: Params) => track(req, p, true);
export const POST = (req: Request, p: Params) => track(req, p, false);
