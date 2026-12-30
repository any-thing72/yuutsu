"use client";
import { optedOut } from "../lib/visitor";
import { useEffect, useState } from "react";
export function Count({ id }: { id: string }) {
  useEffect(() => {
    if (!id.startsWith("reading-") && !optedOut(document.cookie))
      fetch("/api/audience/" + id, { method: "POST", keepalive: true }).catch(
        () => {},
      );
  }, [id]);
  return null;
}
export function Clip({
  label,
  text,
  html,
}: {
  label: string;
  text: string;
  html?: string;
}) {
  const [msg, set] = useState("");
  return (
    <>
      <button
        type="button"
        className="relative"
        aria-label={label + " 복사"}
        onClick={async () => {
          try {
            if (html)
              await navigator.clipboard.write([
                new ClipboardItem({
                  "text/plain": new Blob([text], { type: "text/plain" }),
                  "text/html": new Blob([html], { type: "text/html" }),
                }),
              ]);
            else await navigator.clipboard.writeText(text);
            set("복사됨");
          } catch {
            set("복사 권한을 확인하세요.");
          }
          setTimeout(() => set(""), 2500);
        }}
      >
        <span className={msg === "복사됨" ? "invisible" : ""}>
          {label} 복사
        </span>
        <span
          role="status"
          className="absolute inset-0 flex items-center justify-center"
        >
          {msg === "복사됨" ? msg : ""}
        </span>
      </button>
      {msg && msg !== "복사됨" && <small role="alert">{msg}</small>}
    </>
  );
}
export function NaverLink({ id }: { id: string }) {
  return (
    <a
      className="inline-block my-5 underline underline-offset-4 text-[#245b45]"
      href={"/api/audience/" + id}
      target="_blank"
      rel="noopener noreferrer"
    >
      네이버 프리미엄콘텐츠에서 읽기 ↗
    </a>
  );
}

export function ParagraphCopy({
  parts,
}: {
  parts: { text: string; index: number; type: string }[];
}) {
  const [i, select] = useState(0);
  if (!parts.length) return null;
  return (
    <div className="bar">
      <select
        aria-label="복사할 문단"
        value={i}
        onChange={(e) => select(Number(e.target.value))}
        className="flex-1 min-w-0"
      >
        {parts.map((p, j) => (
          <option key={p.index} value={j}>
            {j + 1}. {p.text.slice(0, 30)}
          </option>
        ))}
      </select>
      <Clip label="선택 문단" text={parts[i]?.text || parts[0].text} />
    </div>
  );
}
export function Batch({
  items,
}: {
  items: { title: string; value: string }[];
}) {
  const [count, set] = useState(0);
  if (!items.length) return null;
  return (
    <details>
      <summary>네이버 패키지 일괄 다운로드</summary>
      <form
        className="stack mt-4"
        method="get"
        action="/api/naver/batch"
        onChange={(e) =>
          set(new FormData(e.currentTarget).getAll("item").length)
        }
      >
        {items.map((item) => (
          <label key={item.value}>
            <input type="checkbox" name="item" value={item.value} />{" "}
            {item.title}
          </label>
        ))}
        <button className="primary" disabled={!count || count > 10}>
          {count > 10
            ? "최대 10편까지 선택하세요"
            : "선택한 " + count + "편 ZIP 다운로드"}
        </button>
      </form>
    </details>
  );
}
