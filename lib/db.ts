import postgres from "postgres";
import { defaults } from "./model";
export const local =
  !process.env.VERCEL &&
  /^postgres:\/\/[^@]+@127\.0\.0\.1:55432\//.test(
    process.env.DATABASE_URL || "",
  );
const g = globalThis as typeof globalThis & { pool?: postgres.Sql };
export const sql = (g.pool ??= postgres(
  process.env.DATABASE_URL || "postgres://localhost:55432/postgres",
  {
    prepare: false,
    max: 4,
    idle_timeout: 10,
    ssl: local ? false : "require",
    connect_timeout: 6,
  },
));
export type Tx = postgres.TransactionSql;
export const json = (x: unknown) => JSON.stringify(x);
export async function settings() {
  if (!process.env.DATABASE_URL) return defaults;
  return {
    ...defaults,
    ...(await sql`select data from settings`)[0].data,
  } as typeof defaults;
}
