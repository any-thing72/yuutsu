import { tick } from "../lib/dispatch";
import { sql } from "../lib/db";
if (!process.env.DATABASE_URL) throw Error("DATABASE_URL 설정 필요");
try {
  do {
    await tick(process.env.X_ONLY === "1");
    if (!process.argv.includes("--watch")) break;
    await new Promise((r) => setTimeout(r, 15000));
  } while (true);
} finally {
  await sql.end();
}
