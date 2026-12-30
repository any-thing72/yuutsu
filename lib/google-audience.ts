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
  if (!key || (!ga && !site)) return;
  const day = koreaDay(),
    token = await accessToken(key);
  async function collect(provider: string, url: string, body: unknown) {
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
    const daily: ActivityDay[] = [];
    const data = [];
    for (const r of rows) {
      if (provider === "ga4") {
        const id = /^\/article\/([0-9a-f-]{36})\/?$/.exec(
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
      } else if (r.impressions >= 5 && /^[가-힣 ]{2,32}$/.test(r.keys[0])) {
        data.push({
          query: r.keys[0],
          clicks: r.clicks,
          impressions: r.impressions,
        });
      }
    }
    await sql`insert into analytics_snapshots values(${provider},${day},${json(provider === "ga4" ? aggregateDays(daily, day) : data)}::text::jsonb)
   on conflict(provider,day) do update set payload=excluded.payload`;
  }
  const tasks = [];
  if (ga && /^\d+$/.test(ga))
    tasks.push(
      collect(
        "ga4",
        "https://analyticsdata.googleapis.com/v1beta/properties/" +
          ga +
          ":runReport",
        {
          dateRanges: [
            { startDate: dayAt(day, -180), endDate: dayAt(day, -1) },
          ],
          dimensions: [{ name: "pagePath" }, { name: "date" }],
          dimensionFilter: {
            filter: {
              fieldName: "pagePath",
              stringFilter: { matchType: "BEGINS_WITH", value: "/article/" },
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
  if (site)
    tasks.push(
      collect(
        "gsc",
        "https://www.googleapis.com/webmasters/v3/sites/" +
          encodeURIComponent(site) +
          "/searchAnalytics/query",
        {
          startDate: dayAt(day, -32),
          endDate: dayAt(day, -3),
          dimensions: ["query"],
          rowLimit: 500,
        },
      ),
    );
  for (const r of await Promise.allSettled(tasks))
    if (r.status === "rejected")
      console.warn("Google 분석 수집 실패 · 권한과 속성 확인");
}
