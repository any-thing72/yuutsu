import {cleanup} from "../lib/comments";
import { tick, dispatchNote } from "../lib/dispatch";
import { sql } from "../lib/db";
if (!process.env.DATABASE_URL) throw Error("DATABASE_URL 설정 필요");
try {
  await cleanup();
  if (process.env.X_POST_ID) {
    const id = process.env.X_POST_ID;
    if (!(await dispatchNote(id)))
      throw Error("실행 가능한 X 예약이 없습니다.");
    const [post] = await sql`select state from x_posts where id=${id}`;
    if (post.state !== "발행") throw Error("X 발행 상태 · " + post.state);
  } else
    do {
      await tick(process.env.X_ONLY === "1");
      if (!process.argv.includes("--watch")) break;
      await new Promise((r) => setTimeout(r, 15000));
    } while (true);
} finally {
  await sql.end();
}
