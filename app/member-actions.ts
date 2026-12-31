"use server";
import { redirect } from "next/navigation";
import { account, member, note, closeAccount } from "../lib/members";
import { sql } from "../lib/db";
export async function readerAction(f: FormData) {
  const get = (k: string) => String(f.get(k) || "");
  const op = get("op"),
    id = get("id");
  let dest = "/account";
  try {
    if (["join", "login", "logout"].includes(op)) {
      const msg = await account(
        op,
        get("email").toLowerCase().trim(),
        get("password"),
      );
      if (msg) dest = "/account?message=" + encodeURIComponent(msg);
    } else {
      const uid = await member();
      if (!uid) throw Error("로그인하세요.");
      if(op==="nickname"){const name=get("nickname").trim(); if(!/^[\p{L}\p{N} _-]{1,20}$/u.test(name)) throw Error(); await sql`update profiles set nickname=${name} where id=${uid}`}
      if(op==="close"&&get("confirm")==="delete")await closeAccount(uid,get("password"));
      if (["cancel", "recheck"].includes(op)) throw Error("결제 중지");
      if (op === "delete")
        await sql`delete from reading_history where user_id=${uid} and article=${id}`;
      if (["save", "remove"].includes(op)) {
        await note(uid, id, op);
        dest = "/article/" + encodeURIComponent(id);
      }
    }
  } catch {
    dest =
      "/account?message=" +
      encodeURIComponent(
        "요청을 처리하지 못했습니다. 계정과 처리 상태를 확인하세요.",
      );
  }
  redirect(dest);
}
export async function progress(id: string, position: number) {
  const uid = await member();
  if (uid && Number.isInteger(position) && position >= 0 && position < 5000)
    await note(uid, id, "read", position);
}
