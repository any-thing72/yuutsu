import { NextRequest, NextResponse } from "next/server";
import { identify } from "../../../../lib/auth";
import { callback, connectX } from "../../../../lib/x-oauth";
const headers = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "same-origin",
  "X-Robots-Tag": "noindex",
};
// A same-origin form restores the strict editor session after X redirects.
export function GET() {
  return new Response(
    `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>X 계정 연결</title><form method="post"><button>편집국에 X 계정 연결 완료하기</button></form><script>document.forms[0].submit()</script></html>`,
    {
      headers: {
        ...headers,
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy":
          "default-src 'none'; script-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
      },
    },
  );
}
export async function POST(req: NextRequest) {
  if (
    !(await identify()) ||
    req.headers.get("origin") !== new URL(callback()).origin
  )
    return new Response(null, { status: 403, headers });
  const [state, verifier] = (
    req.cookies.get("__Host-x-pkce")?.value || ""
  ).split(".");
  const q = req.nextUrl.searchParams,
    code = q.get("code");
  let result = "failed";
  if (
    state &&
    verifier &&
    state === q.get("state") &&
    code &&
    !q.has("error")
  ) {
    try {
      await connectX(code, verifier);
      result = "connected";
    } catch {
      result = "failed";
    }
  }
  const res = NextResponse.redirect(
    new URL("/admin/x?view=settings&oauth=" + result, callback()),
    { status: 303, headers },
  );
  res.cookies.set("__Host-x-pkce", "", { secure: true, path: "/", maxAge: 0 });
  return res;
}
