import { optedOut,googleAllowed } from "./lib/visitor";
import { NextRequest, NextResponse } from "next/server";
import { sql } from "./lib/db";
import { createHash } from "node:crypto";
export async function proxy(req: NextRequest) {
  if (process.env.DATABASE_URL) {
    const ip =
      req.headers.get("x-vercel-forwarded-for") ||
      req.headers.get("x-real-ip") ||
      "local";
    const key = createHash("sha256")
      .update(ip + ":" + Math.floor(Date.now() / 60000))
      .digest("hex");
    const [r] =
      await sql`insert into request_counts values(${key},1,now()+interval '2 minutes') on conflict(bucket) do update set hits=request_counts.hits+1 returning hits`;
    if (r.hits > Number(process.env.RATE_PER_MINUTE || 240))
      return new NextResponse("잠시 후 다시 시도하세요.", {
        status: 429,
        headers: { "Retry-After": "60" },
      });
    if (r.hits === 1) await sql`delete from request_counts where expires<now()`;
  }
  const response = NextResponse.next();
  const images=(process.env.PRESS_ORIGINS||"").split(",").map(x=>x.trim()).filter(x=>/^https:\/\/[a-z0-9.-]+$/i.test(x)).join(" ");
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("Referrer-Policy", "same-origin");
  if (
    (optedOut(req.headers.get("cookie") || "") || !googleAllowed(req.headers.get("cookie")||"")) &&
    !/^\/(admin|api)(\/|$)/.test(req.nextUrl.pathname)
  ) {
    response.headers.set(
      "Content-Security-Policy",
      "connect-src 'self'; img-src 'self' data: blob: "+images+"; script-src 'self' 'unsafe-inline'; frame-src 'self'",
    );
  }
  return response;
}
export const config = {
  matcher: ["/((?!_next/|api/portone|favicon.ico|print-).*)"],
};
