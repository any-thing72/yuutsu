import { NextResponse } from "next/server";
import { identify } from "../../../../lib/auth";
import { authorize, callback } from "../../../../lib/x-oauth";
export async function POST(req: Request) {
  if (!(await identify())) return new Response(null, { status: 403 });
  try {
    if (req.headers.get("origin") !== new URL(callback()).origin)
      return new Response("SITE_URL을 확인하세요.", { status: 403 });
    const { url, state, verifier } = authorize();
    const res = NextResponse.redirect(url, 303);
    res.cookies.set("__Host-x-pkce", state + "." + verifier, {
      httpOnly: true,
      secure: true,
      sameSite: "strict",
      path: "/",
      maxAge: 600,
    });
    return res;
  } catch {
    return new Response(
      "SITE_URL, X_CLIENT_ID, X_CLIENT_SECRET 설정을 확인하세요.",
      { status: 400, headers: { "Content-Type": "text/plain; charset=utf-8" } },
    );
  }
}
