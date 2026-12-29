"use server";
import { after } from "next/server";
import { identify } from "../lib/auth";
import { editX } from "../lib/x";
import { redirect } from "next/navigation";
export async function saveX(f: FormData) {
  const actor = await identify();
  if (!actor) redirect("/admin");
  const op = f.get("op");
  let dest = "/admin/x";
  try {
    const id = await editX(actor, f);
    // If the web deployment has AI credentials, start only the queued check.
    // Otherwise the regular worker retains the job.
    if (id && op === "save" && process.env.OPENAI_API_KEY && process.env.MODEL_RATES)
      after(async () => {
        const { runPostCheck } = await import("../lib/pipeline");
        await runPostCheck(id);
      });
    if (id) dest += "/" + id;
    else if (op === "brief") dest += "?view=candidates";
    else if (op === "config") dest += "?view=settings&saved=1";
  } catch (e) {
    const msg =
      (e as { code?: string }).code === "23505"
        ? "이미 등록된 발행 주소 또는 대기 중인 작업입니다."
        : e instanceof Error && !("code" in e) && !("issues" in e)
          ? e.message
          : "입력값을 확인하세요.";
    if (op === "save") return msg;
    const back = String(f.get("back") || "");
    const url = new URL("/admin/x", "https://local.invalid");
    if (/^[a-f0-9-]{36}$/.test(String(f.get("id"))))
      url.pathname += "/" + f.get("id");
    else if (["write", "settings", "candidates"].includes(back))
      url.searchParams.set("view", back);
    url.searchParams.set("error", msg.slice(0, 180));
    dest = url.pathname + url.search;
  }
  redirect(dest);
}
export async function changeX(f: FormData) {
  await saveX(f);
}
