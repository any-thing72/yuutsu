export default {
  devIndicators: false,
  outputFileTracingIncludes: {
    "/*": ["./fonts/Korean.otf", "./public/print-*.webp"],
  },
  serverExternalPackages: [
    "unpdf",
    "postgres",
    "twitter-text",
    "cheerio",
    "@portone/server-sdk",
  ],
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
};
