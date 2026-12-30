import { NextRequest, NextResponse } from "next/server";
import { member } from "../../../lib/members";
import { sql } from "../../../lib/db";
import { visitorCookie } from "../../../lib/visitor";

export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin");
  if (
    !origin ||
    origin !== req.nextUrl.protocol + "//" + req.headers.get("host") ||
    !["same-origin", null].includes(req.headers.get("sec-fetch-site"))
  )
    return new Response(null, { status: 403 });
  const form = await req.formData();
  const op = String(form.get("op"));
  const back = (status: string) =>
    new NextResponse(null, {
      status: 303,
      headers: {
        Location: "/privacy?result=" + status + "#settings",
        "Cache-Control": "private, no-store",
      },
    });
  if (op === "allow" || op === "deny") {
    // A full document navigation also updates the opt-out CSP.
    const res = back(op);
    const options = {
      path: "/",
      sameSite: "lax" as const,
      secure: req.nextUrl.protocol === "https:",
    };
    res.cookies.set(visitorCookie, op === "deny" ? "off" : "on", {
      ...options,
      maxAge: 365 * 86400,
    });
    if (op === "deny") {
      for (const { name } of req.cookies.getAll()) {
        if (/^_ga(?:_[A-Za-z0-9]+)?$/.test(name))
          res.cookies.set(name, "", { ...options, maxAge: 0 });
      }
    }
    return res;
  }
  const uid = await member();
  if (!uid) return back("login");
  if (op === "consent" && form.get("agree") === "yes") {
    await sql`insert into member_analytics(user_id) values(${uid}) on conflict do nothing`;
  } else if (op === "withdraw") {
    await sql`delete from member_analytics where user_id=${uid}`;
  } else if (op === "erase") {
    await sql`update member_analytics set views=0, clicks=0 where user_id=${uid}`;
  } else return new Response(null, { status: 400 });
  return back(op);
}
