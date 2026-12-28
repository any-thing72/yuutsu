"use client";
import { useFormStatus } from "react-dom";

export function Pending() {
  const { pending, data } = useFormStatus();
  if (!pending) return null;
  const op = data?.get("op");
  return (
    <span className="desk-pending" role="status">
      {op === "save" || op === "manualSave"
        ? "저장 중…"
        : op === "publish"
          ? "발행 요청 중…"
          : "처리 중…"}
    </span>
  );
}
