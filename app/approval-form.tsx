"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";

export function ApprovalForm({
  id,
  version,
  channel,
  children,
}: {
  id: string;
  version: number;
  channel: "post" | "web" | "x";
  children: ReactNode;
}) {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const busy = useRef(false);
  const [state, setState] = useState<
    "idle" | "pending" | "done" | "unknown" | "login"
  >("idle");
  const [message, setMessage] = useState("");
  const url =
    "/api/approval?" +
    new URLSearchParams({ id, version: String(version), channel });
  async function send(body?: FormData) {
    if (busy.current) return;
    busy.current = true;
    setState("pending");
    setMessage(body ? "승인 중…" : "저장 여부 확인 중…");
    try {
      const res = await fetch(url, {
        method: body ? "POST" : "GET",
        headers: { "X-Editorial-Request": "approval" },
        body,
        cache: "no-store",
        signal: AbortSignal.timeout(15000),
      });
      if (res.status >= 500) throw Error();
      const result = await res.json();
      setMessage(result.message);
      setState(res.ok ? "done" : res.status === 401 ? "login" : "idle");
      if (res.ok) router.refresh();
    } catch {
      if (body) {
        busy.current = false;
        return await send();
      }
      setMessage("연결이 끊겨 승인 여부를 확인하지 못했어요.");
      setState("unknown");
    } finally {
      busy.current = false;
    }
  }
  return (
    <form
      className={channel === "post" ? "stack settings-form" : "bar"}
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const button = (event.nativeEvent as SubmitEvent).submitter;
        if (!(button instanceof HTMLButtonElement)) return;
        data.set("op", button.value);
        void send(data);
      }}
    >
      <fieldset className="stack min-w-0" disabled={!ready || state !== "idle"}>
        {children}
      </fieldset>
      {message && (
        <p role={state === "pending" || state === "done" ? "status" : "alert"}>
          {message}
        </p>
      )}
      {state === "login" && <a href="/admin">다시 로그인</a>}
      {state === "unknown" && (
        <button type="button" onClick={() => void send()}>
          승인 여부 확인
        </button>
      )}
    </form>
  );
}
