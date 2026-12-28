import { identify } from "../../../lib/auth";
import { sql } from "../../../lib/db";
import { command } from "../../../lib/editor";
import { editX } from "../../../lib/x";
import { z } from "zod";

const target = z.object({
  id: z.uuid(),
  version: z.coerce.number().int().positive().max(2147483647),
  channel: z.enum(["post", "web", "x"]),
});
function reply(message: string, status: number) {
  return Response.json(
    { message },
    { status, headers: { "Cache-Control": "private, no-store" } },
  );
}

async function handle(req: Request) {
  // Custom header requires a preflight outside this origin. No CORS access.
  if (
    req.headers.get("X-Editorial-Request") !== "approval" ||
    (req.headers.has("Sec-Fetch-Site") &&
      req.headers.get("Sec-Fetch-Site") !== "same-origin")
  )
    return reply("편집국에서 다시 열어 주세요.", 403);
  const actor = await identify();
  if (!actor) return reply("로그인이 만료됐어요. 다시 로그인해 주세요.", 401);
  const parsed = target.safeParse(
    Object.fromEntries(new URL(req.url).searchParams),
  );
  if (!parsed.success) return reply("원고와 버전을 확인하세요.", 400);
  const { id, version, channel } = parsed.data;
  if (req.method === "GET") {
    const rows =
      channel === "post"
        ? await sql`select 1 from x_posts where id=${id} and revision=${version}
          and approval->>'revision'=${String(version)} and state in ('승인','예약','발행 중','발행')`
        : await sql`select 1 from editorial_approvals where article_id=${id} and version=${version}
          and channel=${channel} and revoked is null`;
    return rows.length
      ? reply("승인했습니다.", 200)
      : reply("승인이 확인되지 않았어요. 원고 상태를 확인해 주세요.", 409);
  }
  const data = await req.formData();
  const op = data.get("op");
  if (op !== "approve" && !(op === "manualApprove" && channel === "web"))
    return reply("승인 요청을 확인하세요.", 400);
  if (channel === "post") {
    data.set("id", id);
    data.set("revision", String(version));
    await editX(actor, data);
  } else {
    await command(id, version, op, actor, "", "", channel);
  }
  return reply("승인했습니다.", 200);
}

async function approval(req: Request) {
  try {
    return await handle(req);
  } catch (e) {
    if (e instanceof Error && !("code" in e) && /^[가-힣X]/.test(e.message))
      return reply(e.message.slice(0, 180), 409);
    console.error(
      "Approval request failed",
      e instanceof Error ? e.name : "unknown",
    );
    return reply("승인 결과를 확인할 수 없습니다.", 503);
  }
}
export { approval as GET, approval as POST };
