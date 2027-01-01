import { googleDayStart } from "./traffic-period";
import { pageId } from "./visitor";
import { searchReport } from "./search-console";
import { aggregateDays, type ActivityDay } from "./interest";
// Optional, read-only daily imports. Store aggregates only, never OAuth responses.
import { sign } from "node:crypto";
import { sql, json } from "./db";
import { dayAt, koreaDay } from "./trend-metrics";

const tokenUrl = "https://oauth2.googleapis.com/token";
const encode = (value: unknown) =>
  Buffer.from(json(value)).toString("base64url");
async function accessToken(credentials: string) {
  const { private_key, client_email } = JSON.parse(credentials);
  const iat = Math.floor(Date.now() / 1000);
  const body =
    encode({ alg: "RS256", typ: "JWT" }) +
    "." +
    encode({
      iss: client_email,
      iat,
      exp: iat + 3600,
      aud: tokenUrl,
      scope:
        "https://www.googleapis.com/auth/analytics.readonly https://www.googleapis.com/auth/webmasters.readonly",
    });
  const assertion =
    body +
    "." +
    sign("RSA-SHA256", Buffer.from(body), private_key).toString("base64url");
  const res = await fetch(tokenUrl, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(10000),
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });
  if (!res.ok) throw Error("Google 인증 실패");
  return (await res.json()).access_token as string;
}

export async function importAudience() {
  const {
    GOOGLE_SERVICE_ACCOUNT_JSON: key,
    GA4_PROPERTY_ID: ga,
    GSC_SITE_URL: site,
  } = process.env;
  const day = koreaDay();
  const [cutover]=await sql`select ${googleDayStart}::text as ga_start, (magazine_since at time zone 'Asia/Seoul')::date::text as day from settings`
  const done =
    await sql`select provider from analytics_snapshots where day=${day} and (provider='ga4' or (payload->0->>'site'=${site || ""} and payload->0 ? 'queries'))`;
  const needGa =
    day > cutover.ga_start && ga && /^\d+$/.test(ga) && !done.some((x) => x.provider === "ga4");
  const needSearch = !done.some((x) => x.provider === "gsc");
  if (!needGa && !needSearch) return;
  async function save(provider: string, data: unknown) {
    await sql`insert into analytics_snapshots values(${provider},${day},${json(data)}::text::jsonb)
   on conflict(provider,day) do update set payload=excluded.payload where not (analytics_snapshots.payload->0 ? 'queries') or excluded.payload->0 ? 'queries'`;
  }
  async function failure(error: string) {
    await save("gsc", [{ error, site: site || "" }]);
  }
  if (!key || !site) {
    if (needSearch) await failure("인증 또는 속성 미설정");
    if (!key || !needGa) return;
  }
  const token = await accessToken(key).catch(async () => {
    if (site && needSearch) await failure("Google 인증 실패");
    throw Error("Google 인증 실패");
  });
  async function request(provider: string, url: string, body: unknown) {
    const res = await fetch(url, {
      method: "POST",
      redirect: "error",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: json(body),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw Error(provider + " " + res.status);
    const { rows = [], rowCount, metadata } = await res.json();
    if (
      provider === "ga4" &&
      (rowCount > rows.length || metadata?.dataLossFromOtherRow)
    )
      throw Error("GA4 불완전한 응답");
    if (!Array.isArray(rows)) throw Error("Google 응답 오류");
    return rows.filter((row:any)=>(provider==="ga4"?row.dimensionValues[1].value:row.keys[0].replaceAll("-",""))>=(provider==="ga4"?cutover.ga_start:cutover.day).replaceAll("-",""));
  }
  async function collect(provider: string, url: string, body: unknown) {
    const rows = await request(provider, url, body);
    const daily: ActivityDay[] = [];

    for (const r of rows) {
      const id =
        r.dimensionValues[0].value === "/"
          ? pageId(0)
          : /^\/article\/([0-9a-f-]{36})\/?$/.exec(
              r.dimensionValues[0].value,
            )?.[1];
      if (id)
        daily.push({
          date: r.dimensionValues[1].value.replace(
            /^(\d{4})(\d{2})(\d{2})$/,
            "$1-$2-$3",
          ),
          id,
          views: Number(r.metricValues[0].value),
          seconds: Number(r.metricValues[1].value),
        });
    }
    await save("ga4", aggregateDays(daily, day));
  }
  const tasks = [];
  if (needGa)
    tasks.push(
      collect(
        "ga4",
        "https://analyticsdata.googleapis.com/v1beta/properties/" +
          ga +
          ":runReport",
        {
          dateRanges: [
            { startDate: [cutover.ga_start,dayAt(day,-180)].sort()[1], endDate: dayAt(day, -1) },
          ],
          dimensions: [{ name: "pagePath" }, { name: "date" }],
          dimensionFilter: {
            filter: {
              fieldName: "pagePath",
              stringFilter: {
                matchType: "FULL_REGEXP",
                value: "/|/article/[0-9a-f-]{36}/?",
              },
            },
          },
          metrics: [
            { name: "screenPageViews" },
            { name: "userEngagementDuration" },
          ],
          orderBys: [{ metric: { metricName: "screenPageViews" }, desc: true }],
          limit: 250000,
        },
      ),
    );
  if (site && needSearch) {
    const url =
      "https://www.googleapis.com/webmasters/v3/sites/" +
      encodeURIComponent(site) +
      "/searchAnalytics/query";
    tasks.push(
      (async () => {
        const ids = new Set(
          (
            await sql`select id from published where not paid and published_at<=now()`
          ).map((x) => String(x.id)),
        );
        const report = await searchReport(site, day, ids, (body) =>
          request("gsc", url, body),
        );
        await save("gsc", [{ site, ...report }]);
      })().catch(async (e) => {
        await failure(
          /^gsc \d+$|^확정 데이터 미수신$|^Search Console 수집 한도$/.test(
            e.message,
          )
            ? e.message
            : "수집 실패",
        );
        throw e;
      }),
    );
  }
  for (const r of await Promise.allSettled(tasks))
    if (r.status === "rejected")
      console.warn("Google 분석 수집 실패 · 권한과 속성 확인");
}
