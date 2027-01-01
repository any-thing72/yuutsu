"use server";
import {timesSchema} from "../lib/daily-edition";
import {setBrowserExclusion} from "../lib/traffic";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { identify, login } from "../lib/auth";
import { sql, json } from "../lib/db";
import { rerun, enqueue, command, save, check, reconcile } from "../lib/editor";
import { editX } from "../lib/x";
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
  daily: positive.max(3),
  publishTimes:timesSchema,
  naverDaily:z.coerce.number().int().min(0),
  xDaily:z.coerce.number().int().min(0),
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
  autoReleases: z.boolean(),
});
export async function persistSettings(channel: "desk" | "x", f: FormData) {
  const actor = await identify();
  if (!actor) return "로그인 시간이 만료됐어요. 다시 로그인하세요.";
  try {
    if (channel === "x") {
      f.set("op", "config");
      await editX(actor, f);
    } else {
      const result = config.safeParse({
        ...Object.fromEntries(f),
        enabled: f.has("enabled"),
        autoReleases: f.has("autoReleases"),
      });
      if (!result.success) {
        const hints: Record<string, string> = {
          weights:
            "배점은 양수 5개를 쉼표로 구분하고 합계가 100이 되도록 입력하세요.",
          limit: "회당 수집 수는 1~30 사이의 정수로 입력하세요.",
          daily: "기사 수는 1~3 사이의 정수로 입력하세요.",
          publishTimes:"한국 시간 HH:MM을 쉼표로 구분해 중복 없이 입력하세요.",
          hours: "수집 간격은 1시간 이상의 정수로 입력하세요.",
          tokens: "출력 토큰은 1~16,000 사이의 정수로 입력하세요.",
          budget: "일일 한도는 0 이상의 숫자로 입력하세요.",
          threshold: "채택 기준점은 1~100 사이의 정수로 입력하세요.",
        };
        return (
          hints[String(result.error.issues[0].path[0])] ||
          "빈 항목을 확인하세요."
        );
      }
      const rows =
        await sql`update settings set data=${json(result.data)}::text::jsonb returning id`;
      if (!rows.length) return "설정 정보를 찾지 못했습니다.";
    }
    return "";
  } catch (error) {
    if (
      channel === "x" &&
      error instanceof Error &&
      error.message.startsWith("비율 합계")
    )
      return error.message;
    return "설정을 저장하지 못했습니다. 잠시 후 다시 시도하세요.";
  }
}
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
      } else if (op==="excludeBrowser"){
        await setBrowserExclusion(field("exclude")==="1");
        dest="/admin/settings";
      } else if (op === "resolve") {
        check(f.has("confirmed"), "실제 게시 여부를 확인하세요.");
        await reconcile(id, field("remoteId"));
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
          ["0-8", "0-1", "2-3", "2-8", "4-8"].includes(field("range")),
          "실행 범위 오류",
        );
        let context: Record<string, unknown> =
          field("range") === "2-8" ? { library: true } : {};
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
      } else if (op === "save" || op === "manualSave") {
        const manual = op === "manualSave";
        if (manual)
          check(id && v > 0, "기존 원고를 수정할 때만 선택할 수 있습니다.");
        await sql.begin(async (t) => {
          if (id)
            await t`update pipeline_jobs set status='취소', updated=now() where stage=8 and status='대기' and context->>'article'=${id} and context->>'version'=${String(v)}`;
          const result = await save(
            t,
            JSON.parse(field("draft")),
            id || undefined,
            v || undefined,
            undefined,
            manual ? "수동 검토" : "검증 중",
          );
          dest = id && field("back") === "/admin" ? "/admin" : "/admin/edit/" + result.article;
          if (!manual) await enqueue(8, 8, result, t);
        });
      } else
        await command(
          id,
          v,
          op==="slot"?"publish":op,
          actor,
          field("value"),
          op==="slot"?"slot":field("due"),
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
