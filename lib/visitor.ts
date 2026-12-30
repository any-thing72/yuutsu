export const visitorCookie = "yuutsu_analytics";
export function optedOut(cookie: string) {
  return cookie
    .split(";")
    .some((item) => item.trim() === visitorCookie + "=off");
}
