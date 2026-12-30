import { gaSettings } from "../../../lib/ga-settings";
import { NextRequest, NextResponse } from "next/server";
import { member } from "../../../lib/members";
import { sql } from "../../../lib/db";
import {
  googleCookie,
  memberCookie,
  visitorCookie,
} from "../../../lib/visitor";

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
  const res = back(op);
  const options = {
    path: "/",
    sameSite: "lax" as const,
    secure: req.nextUrl.protocol === "https:",
    maxAge: 365 * 86400,
  };
  const set = (key: string, on: boolean) =>
    res.cookies.set(key, on ? "on" : "off", options);
  if (
    ![
      "allow",
      "deny",
      "all",
      "googleOn",
      "googleOff",
      "consent",
      "withdraw",
      "erase",
    ].includes(op)
  )
    return new Response(null, { status: 400 });
  if (op === "all" || op === "deny" || op === "allow")
    set(visitorCookie, op === "allow");
  if (op === "googleOn") {
    if (
      gaSettings().reason ||
      form.get("google") !== "yes" ||
      form.get("transfer") !== "yes"
    )
      return back("unavailable");
    set(googleCookie, true);
  }
  if (op === "all" || op === "googleOff") {
    set(googleCookie, false);
    for (const { name } of req.cookies.getAll()) {
      if (/^_ga(?:_[A-Za-z0-9]+)?$/.test(name))
        res.cookies.set(name, "", { ...options, maxAge: 0 });
    }
  }
  if (["all", "consent", "withdraw", "erase"].includes(op)) {
    const uid = await member();
    if (!uid && op !== "all") return back("login");
    if (op === "all" || op === "withdraw") {
      set(memberCookie, false);
      if (uid) await sql`delete from member_analytics where user_id=${uid}`;
    } else if (op === "consent") {
      if (form.get("agree") !== "yes")
        return new Response(null, { status: 400 });
      await sql`insert into member_analytics(user_id) values(${uid!}) on conflict do nothing`;
      set(memberCookie, true);
    } else
      await sql`update member_analytics set views=0, clicks=0 where user_id=${uid!}`;
  }
  return res;
}
