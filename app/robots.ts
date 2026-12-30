import { siteOrigin } from "../lib/site";
import { sql } from "../lib/db";
export const dynamic = "force-dynamic";
export default async function robots() {
  const [options] = process.env.DATABASE_URL
    ? await sql`select * from site_options`
    : [];
  return {
    sitemap: options?.crawl === false ? undefined : siteOrigin + "/sitemap.xml",
    rules: [
      {
        userAgent: "*",
        disallow:
          options?.crawl === false
            ? ["/"]
            : ["/admin", "/account", "/checkout", "/api"],
      },
      ...(!options?.ai_crawl
        ? [
            {
              userAgent: [
                "GPTBot",
                "CCBot",
                "Google-Extended",
                "ClaudeBot",
                "Bytespider",
              ],
              disallow: "/",
            },
          ]
        : []),
    ],
  };
}
