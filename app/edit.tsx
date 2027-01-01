"use client";
import {minute,bodyLength} from "../lib/magazine"
import { ArticleFigure } from "./article-figure";
import { Pending } from "./pending";
import { useState } from "react";
import { Block, kinds } from "../lib/model";
import { act } from "./actions";
import { ArrowUp, ArrowDown, Trash2 } from "lucide-react";
import {markets,type ReleaseMarket} from "../lib/releases"
type Draft = {
  releaseMarket?:ReleaseMarket|null;
  title: string;
  category: string;
  cover?: string | null;
  blocks: Block[];
  refs: { id: string; location: string }[];
};
export function Edit({
  inline = false,
  data,
  id,
  v,
  categories,
  sources,
}: {
  inline?: boolean;
  data: Draft;
  id: string;
  v: number;
  categories: string[];
  sources: { id: string; title: string }[];
}) {
  const [d, set] = useState(data);
  const dirty = JSON.stringify(d) !== JSON.stringify(data);
  function move(i: number, n: number) {
    const blocks = d.blocks.slice();
    const [b] = blocks.splice(i, 1);
    if (n) blocks.splice(i + n, 0, b);
    set({ ...d, blocks });
  }
  const patch = (i: number, p: Partial<Block>) =>
    set({
      ...d,
      blocks: d.blocks.map((b, j) => (i === j ? { ...b, ...p } : b)),
    });
  return (
    <form action={act} className="stack" data-edited={dirty}>
      <Pending />
      <input type="hidden" name="draft" value={JSON.stringify(d)} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="version" value={v} />
      <input type="hidden" name="back" value={inline ? "/admin" : "/admin/edit/" + (id || "new")} />
      <label>
        제목
        <input
          required
          value={d.title}
          onChange={(e) => set({ ...d, title: e.target.value })}
        />
      </label>
      <div className="bar">
        <select
          aria-label="카테고리"
          value={d.category}
          onChange={(e) => set({ ...d, category: e.target.value })}
        >
          {categories.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        {d.category==="뉴스"&&<select aria-label="뉴스 분류" value={d.releaseMarket||""} onChange={e=>set({...d,releaseMarket:e.target.value as ReleaseMarket||undefined})}>
          <option value="">제목에서 발매 지역 구분</option>
          <option value="all">일반 뉴스</option>
          <option value="jp">{markets.jp}</option>
          <option value="kr">{markets.kr}</option>
        </select>}
        <select
          aria-label="대표 삽화"
          value={d.cover || ""}
          onChange={(e) => set({ ...d, cover: e.target.value || null })}
        >
          <option value="">삽화 없음</option>
          {["저녁 풍경", "균등한 칸", "넓어지는 칸", "좁아지는 칸"].map((n, i) => (
            <option key={i} value={"/print-" + i + ".webp"}>
              {n}
            </option>
          ))}
        </select>
      </div>
      {minute(d.category)&&<p role="status">1분 만화학 · 본문 {bodyLength(d.blocks)}자 / 300~500자 · 참고문헌 제외</p>}
      {d.blocks.map((b, i) => (
        <div key={i}>
          <div className="bar">
            <select
              aria-label="블록 유형"
              value={b.type}
              onChange={(e) =>
                patch(i, { type: e.target.value as Block["type"] })
              }
            >
              {kinds.map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
            <button
              type="button"
              aria-label="위로"
              disabled={!i}
              onClick={() => move(i, -1)}
            >
              <ArrowUp size={16} />
            </button>
            <button
              type="button"
              aria-label="아래로"
              disabled={i === d.blocks.length - 1}
              onClick={() => move(i, 1)}
            >
              <ArrowDown size={16} />
            </button>
            <button type="button" aria-label="삭제" onClick={() => move(i, 0)}>
              <Trash2 size={16} />
            </button>
          </div>
          {b.type === "이미지" && b.text === "/panel-paths.png" && (
            <img src={b.text} alt={b.source || "칸을 읽는 두 가지 순서"} />
          )}
          <textarea
            aria-label={b.type}
            required
            rows={Math.min(15, Math.max(2, Math.ceil(b.text.length / 30)))}
            value={b.text}
            placeholder={
              b.type === "이미지"
                ? "/print-0.webp"
                : ["차트", "표", "비교"].includes(b.type)
                  ? "행마다 항목|값"
                  : b.type === "과정도"
                    ? "한 줄에 한 단계"
                    : ["인터랙티브", "연구 시각화", "개념도"].includes(b.type)
                      ? "한 줄에 항목|값과 단위|상세 설명"
                      : b.type
            }
            onChange={(e) => patch(i, { text: e.target.value })}
          />
          {[
            "이미지",
            "차트",
            "비교",
            "표",
            "과정도",
            "개념도",
            "연구 시각화",
            "인터랙티브",
          ].includes(b.type) && (
            <input
              required={b.type === "차트"}
              placeholder={b.type === "이미지" ? "이미지 대체 텍스트" : "그림 출처 또는 원문 위치"}
              value={b.source || ""}
              onChange={(e) => patch(i, { source: e.target.value })}
            />
          )}
          {["비교", "표", "과정도"].includes(b.type) && b.text.trim() && (
            <ArticleFigure block={b} />
          )}
        </div>
      ))}
      <button
        type="button"
        onClick={() =>
          set({ ...d, blocks: [...d.blocks, { type: "문단", text: "" }] })
        }
      >
        블록 추가
      </button>
      <strong>참고문헌</strong>
      {d.refs.map((r, i) => (
        <div key={r.id}>
          {i + 1}. {sources.find((s) => s.id === r.id)?.title}
          <input
            required
            placeholder="근거 위치"
            value={r.location}
            onChange={(e) =>
              set({
                ...d,
                refs: d.refs.map((x, j) =>
                  i === j ? { ...x, location: e.target.value } : x,
                ),
              })
            }
          />
          <button
            type="button"
            onClick={() => set({ ...d, refs: d.refs.filter((x) => x !== r) })}
          >
            제외
          </button>
        </div>
      ))}
      <select
        aria-label="참고문헌 추가"
        value=""
        onChange={(e) =>
          set({ ...d, refs: [...d.refs, { id: e.target.value, location: "" }] })
        }
      >
        <option value="" disabled>
          참고문헌 추가
        </option>
        {sources
          .filter((s) => !d.refs.some((r) => r.id === s.id))
          .map((s) => (
            <option value={s.id} key={s.id}>
              {s.title}
            </option>
          ))}
      </select>
      {id && (
        <button
          className="primary"
          name="op"
          value="manualSave"
          disabled={!dirty || !d.refs.length || !d.blocks.length}
        >
          AI 재검증 없이 저장
        </button>
      )}
      <button
        className={id ? "" : "primary"}
        name="op"
        value="save"
        disabled={!d.refs.length || !d.blocks.length || (!!id && !dirty)}
      >
        저장 후 재검증
      </button>
      {id && dirty && (
        <small>
          저장하면 기존 승인과 예약이 취소되고 공개 중인 기사는 내려갑니다.
        </small>
      )}
    </form>
  );
}
export function Copy({ value }: { value: string }) {
  const [label, set] = useState("복사");
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          set("복사됨");
        } catch {
          set("직접 선택해 복사하세요");
        }
      }}
    >
      {label}
    </button>
  );
}
