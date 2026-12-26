"use client";

import { useRef, useState, type ReactNode } from "react";
import { persistSettings } from "./actions";

export function SettingsForm({
  children,
  channel = "desk",
}: {
  children: ReactNode;
  channel?: "desk" | "x";
}) {
  const busy = useRef(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  return (
    <form
      className="stack settings-form"
      onChange={() => setMessage("")}
      onInvalid={() => {
        setFailed(true);
        setMessage("필수 항목과 입력 범위를 확인하세요.");
      }}
      onSubmit={async (event) => {
        event.preventDefault();
        if (busy.current) return;
        const data = new FormData(event.currentTarget);
        busy.current = true;
        setPending(true);
        setMessage("");
        try {
          const error = await persistSettings(channel, data);
          setFailed(Boolean(error));
          setMessage(error || "설정을 저장했습니다.");
        } catch {
          setFailed(true);
          setMessage(
            "저장 결과를 확인하지 못했어요. 연결을 확인한 뒤 다시 시도하세요.",
          );
        } finally {
          busy.current = false;
          setPending(false);
        }
      }}
    >
      <fieldset className="stack min-w-0" disabled={pending}>
        {children}
      </fieldset>
      <div>
        <button
          className="primary"
          type="submit"
          disabled={pending}
          aria-busy={pending}
        >
          {pending
            ? "저장 중…"
            : channel === "x"
              ? "운영 설정 저장"
              : "설정 저장"}
        </button>
        <p role={failed ? "alert" : "status"}>{message}</p>
      </div>
    </form>
  );
}
