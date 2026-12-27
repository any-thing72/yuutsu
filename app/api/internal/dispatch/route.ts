import { xEnabled } from "../../../../lib/x-oauth";
import { sql } from "../../../../lib/db";
import { dispatch, dispatchNote } from "../../../../lib/dispatch";

export const maxDuration = 60;

export async function POST(request: Request) {
  const match = /^Bearer ([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/.exec(
    request.headers.get("authorization") || "",
  );
  if (!match) return new Response(null, { status: 401 });
  const [ticket] =
    await sql`update editorial_private.dispatch_tickets set consumed_at=now()
    where ticket=${match[1]}::uuid and consumed_at is null and created_at>now()-interval '90 seconds'
    returning kind,target`;
  if (!ticket) return new Response(null, { status: 401 });
  const enabled =
    xEnabled() &&
    !!process.env.X_CLIENT_ID &&
    !!process.env.X_CLIENT_SECRET &&
    !!process.env.SITE_URL;
  if (ticket.kind === "probe")
    return Response.json({
      clock: true,
      xConfigured: enabled,
      publishing: xEnabled(),
      explicit: process.env.X_ENABLED !== undefined,
      clientId: !!process.env.X_CLIENT_ID,
      secret: !!process.env.X_CLIENT_SECRET,
      site: !!process.env.SITE_URL,
    });
  if (ticket.kind === "post" && !enabled)
    return new Response(null, { status: 503 });
  const claimed =
    ticket.kind === "post"
      ? await dispatchNote(ticket.target)
      : await dispatch(false, ticket.target);
  return Response.json({ claimed });
}
