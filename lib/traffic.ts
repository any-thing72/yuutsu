import { cookies } from "next/headers";
import { member } from "./members";
import { local } from "./db";
import { siteOrigin } from "./site";

export const excludeCookie = "manazashi_exclude";
export function productionReader(host: string) {
  return (
    process.env.VERCEL_ENV === "production" && host === new URL(siteOrigin).host
  );
}
export async function excludedBrowser() {
  return (await cookies()).get(excludeCookie)?.value === "1";
}
// Called only by the authenticated editorial action. This preference grants no access.
export async function setBrowserExclusion(on: boolean) {
  const jar = await cookies();
  jar.set(excludeCookie, on ? "1" : "", {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: !local,
    maxAge: on ? 365 * 86400 : 0,
  });
}
export async function readerRequest(req: Request, reader = member) {
  const cookie = req.headers.get("cookie") || "";
  if (
    !productionReader(req.headers.get("host") || new URL(req.url).host) ||
    /(^|;\s*)manazashi_exclude=1(?:;|$)/.test(cookie) ||
    /bot|crawler|spider|headless|slurp|facebookexternalhit|preview|lighthouse|socialshare/i.test(
      req.headers.get("user-agent") || "",
    ) ||
    req.headers.has("purpose") ||
    req.headers.has("sec-purpose")
  )
    return false;
  try {
    // Only the editor login issues this HttpOnly session. Exclude even stale tokens.
    if (/(^|;\s*)editor=/.test(cookie)) return false;
    if (/(^|;\s*)reader=/.test(cookie)) {
      const id = await reader();
      return (
        !!id && !!process.env.ADMIN_USER_ID && id !== process.env.ADMIN_USER_ID
      );
    }
    return true;
  } catch {
    return false;
  }
}
