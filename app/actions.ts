"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { identify, login } from "../lib/auth";
import { sql, json } from "../lib/db";
import { rerun, enqueue, command, save, check, reconcile } from "../lib/editor";
import { upload } from "../lib/research";
const positive = z.coerce.number().int().positive();
const config = z.object({
  categories: z
    .string()
    .transform((s) => [
      ...new Set(
        s
          .split(",")
          .map((v) => v.trim())
          .filter(Boolean),
      ),
    ])
    .refine((a) => a.length > 0),
  query: z.string().trim().min(1),
  interests: z.string().min(1),
  model: z.string().min(1),
  hours: positive,
  limit: positive.max(30),
  tokens: positive.max(16000),
  daily: positive,
  budget: z.coerce.number().nonnegative(),
  threshold: positive.max(100),
  weights: z
    .string()
    .transform((s) => s.split(",").map(Number))
    .refine(
      (w) =>
        w.length === 5 &&
        w.every((n) => n > 0) &&
        w.reduce((a, b) => a + b) === 100,
    ),
  enabled: z.boolean(),
});
export async function act(f: FormData) {
  const field = (k: string) => String(f.get(k) || "");
  const op = field("op"),
    id = field("id"),
    v = Number(field("version"));
  let dest = /^\/admin(\/[-a-z0-9]+){0,2}$/.test(field("back"))
    ? field("back")
    : "/admin";
  try {
    if (op === "login") await login(field("email"), field("password"));
    else {
      const actor = await identify();
      if (!actor) throw Error("다시 로그인하세요.");
      if (op === "logout") {
        (await cookies()).delete("editor");
        dest = "/admin";
      } else if (op === "resolve") {
        check(f.has("confirmed"), "실제 게시 여부를 확인하세요.");
        await reconcile(id, field("remoteId"));
      } else if (op === "settings") {
        const data = config.parse({
          ...Object.fromEntries(f),
          enabled: f.has("enabled"),
        });
        await sql`update settings set data=${json(data)}::text::jsonb`;
      } else if (op === "upload") {
        check(f.has("rights"), "저장과 자동 분석 권한을 확인하세요.");
        await upload(
          f.get("file") as File,
          field("title"),
          field("rightsInfo"),
          f.has("complete"),
        );
      } else if (op === "run") {
        const [start, end] = z
          .tuple([z.number().int().min(0).max(4), z.number().int().max(8)])
          .parse(field("range").split("-").map(Number));
        check(
          ["0-8", "0-1", "2-3", "4-8"].includes(field("range")),
          "실행 범위 오류",
        );
        let context = {};
        if (start === 4) {
          const [topic] =
            await sql`select evaluation from topics where id=${id}`;
          check(topic?.evaluation?.accepted, "선정된 주제가 아닙니다.");
          context = { topic: id };
        } else if (start === 2 && id) context = { ids: [id] };
        await enqueue(start, end, context);
        dest = "/admin/runs";
      } else if (op === "retry") {
        await rerun(id);
      } else if (op === "save") {
        await sql.begin(async (t) => {
          const result = await save(
            t,
            JSON.parse(field("draft")),
            id || undefined,
            v || undefined,
          );
          dest = "/admin/edit/" + result.article;
          await enqueue(8, 8, result, t);
        });
      } else
        await command(
          id,
          v,
          op,
          actor,
          field("value"),
          field("due"),
          z.enum(["web", "x"]).parse(field("channel") || "web"),
        );
    }
  } catch (e) {
    const msg =
      e instanceof z.ZodError
        ? "입력값을 확인하세요. " +
          e.issues.map((i) => i.path.join(".")).join(", ")
        : (e as { code?: string }).code === "23505"
          ? "이미 등록된 작업 또는 자료입니다."
          : e instanceof Error && !("code" in e)
            ? e.message
            : "데이터 처리에 실패했습니다.";
    redirect(dest + "?error=" + encodeURIComponent(msg.slice(0, 250)));
  }
  redirect(dest);
}
