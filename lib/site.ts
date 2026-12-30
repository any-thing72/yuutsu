export const siteOrigin = new URL(
  process.env.SITE_URL || "https://yuutsu.vercel.app",
).origin;
