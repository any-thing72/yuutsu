"use client";
import { useState, type ReactNode } from "react";
import { Details } from "./details";

export function DeferredDetail({
  kind,
  id,
  label,
  children,
}: {
  kind: "source" | "run" | "history";
  id: string;
  label: string;
  children?: ReactNode;
}) {
  const [data, setData] = useState<Record<string, any>>();
  const [failed, setFailed] = useState(false);
  async function load() {
    setFailed(false);
    try {
      const response = await fetch(
        "/api/editor-detail?" + new URLSearchParams({ kind, id }),
        { cache: "no-store", signal: AbortSignal.timeout(15000) },
      );
      if (!response.ok) throw Error();
      setData(await response.json());
    } catch {
      setFailed(true);
    }
  }
  const m = data?.metadata;
  const url =
    data?.url ||
    m?.sourceUrl ||
    (data?.pmcid
      ? "https://pmc.ncbi.nlm.nih.gov/articles/" + data.pmcid + "/"
      : data?.doi
        ? "https://doi.org/" + data.doi
        : "");
  return (
    <details
      onToggle={(event) => {
        if (event.target === event.currentTarget && event.currentTarget.open && !data && !failed) void load();
      }}
    >
      <summary>{label}</summary>
      {children}
      {failed ? (
        <button type="button" onClick={load}>
          다시 불러오기
        </button>
      ) : !data ? (
        <small role="status">불러오는 중…</small>
      ) : kind === "history" ? (
        data.versions.map((h: {version:number; data:unknown}) => (
          <details key={h.version}>
            <summary>버전 {h.version}</summary>
            <Details value={h.data} />
          </details>
        ))
      ) : kind === "source" ? (
        <>
          {/^https?:\/\//i.test(url) && (
            <a href={url} target="_blank" rel="noreferrer">
              원문 열기 ↗
            </a>
          )}
          <p>
            {m.authors} {m.journal} {m.date}
          </p>
          {m.flagged && <p>철회·정정 여부 확인 필요</p>}
          <p>{m.abstract}</p>
          <Details value={data.sections} />
        </>
      ) : (
        <>
          <Details value={data.output} />
          <details>
            <summary>사용 자료와 입력</summary>
            <Details value={data.input} />
          </details>
        </>
      )}
    </details>
  );
}
