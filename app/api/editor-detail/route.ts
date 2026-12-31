import { identify, storage } from "../../../lib/auth";
import { sql } from "../../../lib/db";
import { z } from "zod";

export async function GET(req: Request) {
  if (!(await identify())) return new Response(null, { status: 401 });
  const params = new URL(req.url).searchParams;
  const id = params.get("id");
  if (!id || !z.uuid().safeParse(id).success)
    return new Response(null, { status: 400 });
  const kind = params.get("kind");
  if (kind === "history") {
    const versions = await sql`select version,data from article_versions where article_id=${id} order by version desc`;
    return Response.json({versions}, { headers: { "Cache-Control": "private, no-store" } });
  }
  const [data] =
    kind === "source"
      ? await sql`select d.path,d.sections,s.metadata,s.doi from sources s left join source_documents d on d.source_id=s.id where s.id=${id}`
      : kind === "run"
        ? await sql`select input,output from agent_runs where created>=(select magazine_since from settings) and id=${id}`
        : [];
  if (!data) return new Response(null, { status: 404 });
  if (data.path) {
    const { data: file, error } = await storage().createSignedUrl(
      data.path,
      1800,
    );
    if (error) return new Response(null, { status: 502 });
    data.url = file.signedUrl;
    delete data.path;
  }
  return Response.json(data, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
