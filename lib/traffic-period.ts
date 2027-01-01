import { sql } from "./db";

// GA4 aggregates complete days. The first usable report is collected after
// the first complete day following the cutover, never on the cutover date.
export const readerDayStart = sql`(select (coalesce(traffic_since,magazine_since) at time zone 'Asia/Seoul')::date from settings)`;
export const googleDayStart = sql`(select coalesce((traffic_since at time zone 'Asia/Seoul')::date+1,(magazine_since at time zone 'Asia/Seoul')::date) from settings)`;
export const googleReportStart = sql`(select case when traffic_since is null then (magazine_since at time zone 'Asia/Seoul')::date else (traffic_since at time zone 'Asia/Seoul')::date+2 end from settings)`;
export const topicStart = sql`(select coalesce(traffic_since,'-infinity'::timestamptz) from settings)`;
