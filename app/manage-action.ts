"use server";
import { after } from "next/server";
import { packageFor } from "../lib/package";
import { identify } from "../lib/auth";
import { manage } from "../lib/manage";
import { redirect } from "next/navigation";
export async function update(f: FormData) {
  const actor = await identify();
  if (!actor) redirect("/admin");
  const back = String(f.get("back"));
  const dest = /^\/admin\/(analytics|concepts|collections|sales|edit\/[a-f0-9-]+)$/.test(
    back,
  )
    ? back
    : "/admin";
  try {
    await manage(actor, f);
    if (f.get("op") === "naverApprove") {
      const id = String(f.get("id"));
      after(async () => {
        await packageFor(id);
      });
    }
  } catch (e) {
    const message =
      (e as { code?: string }).code === "23505"
        ? "이미 등록한 명칭 또는 항목입니다."
        : e instanceof Error && !("code" in e) && !("data" in e)
          ? e.message
          : "작업 실패 · 설정과 입력 내용을 확인하세요.";
    redirect(dest + "?error=" + encodeURIComponent(message.slice(0, 180)));
  }
  redirect(dest);
}
