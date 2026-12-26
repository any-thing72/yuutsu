import { renderEdition } from "../lib/edition";
import { Clip, ParagraphCopy } from "./clipboard";
import type { Edition } from "../lib/naver";
import { packageFor, manuscript } from "../lib/package";
export async function PackagePreview({
  a,
  revision,
}: {
  a: Edition;
  revision: string;
}) {
  const m = await packageFor(a.id, revision).catch(() => null);
  if (!m)
    return (
      <p role="alert">
        패키지를 준비하지 못했습니다. 승인 상태와 그림 데이터를 확인한 뒤
        새로고침하세요.
      </p>
    );
  const { body, refs, paragraphs } = manuscript(a);
  const file = (name: string) =>
    "/api/naver/" +
    a.id +
    "?revision=" +
    revision +
    "&file=" +
    encodeURIComponent(name);
  const figures = (index: number) =>
    m.images
      .filter((img) => img.index === index)
      .map((img) => (
        <figure key={img.name} className="my-5">
          <img
            loading="lazy"
            src={file(img.name) + "&view=1"}
            alt={img.caption}
            className="w-full"
          />
          <figcaption>
            <a href={file(img.name)} download>
              {index < 0 ? "대표 이미지" : img.name.split("/")[1]} 다운로드
            </a>
            <br />
            <small>
              {index >= 0 && a.blocks[index + 1]?.type === "그림 설명"
                ? ""
                : img.caption + " · "}
              {img.source}
            </small>
          </figcaption>
        </figure>
      ));
  return (
    <>
      <a href={file("zip")} className="package-download" download>
        발행용 패키지 다운로드
      </a>
      <div className="bar">
        <Clip label="제목" text={a.title} />
        <Clip label="본문" text={body} />
        {refs && <Clip label="참고문헌" text={refs} />}
        {a.paid && <Clip label="미리보기" text={a.preview} />}
        <Clip label="상품 소개" text={a.description} />
      </div>
      <details>
        <summary>네이버 원고 미리보기 · 원본 버전 {m.version}</summary>
        <ParagraphCopy key={revision} parts={paragraphs} />
        {figures(-1)}
        {a.blocks.map((b, index) => {
          const p = paragraphs.find((p) => p.index === index);
          if (!p) return <div key={index}>{figures(index)}</div>;
          return (
            <div className="my-4 whitespace-pre-wrap" key={index}>
              {b.type === "소제목" ? (
                <h2>{p.text}</h2>
              ) : b.type === "그림 설명" ? (
                <small>{p.text}</small>
              ) : b.type === "정의" ? (
                <blockquote>{p.text}</blockquote>
              ) : (
                p.text
              )}
            </div>
          );
        })}
        {refs && (
          <>
            <strong>참고문헌</strong>
            <p className="whitespace-pre-wrap">{refs}</p>
          </>
        )}
      </details>
      <details>
        <summary>발행 안내와 개별 파일</summary>
        <p className="mt-3">
          이미지는 순서대로 직접 첨부하세요. 서식 복사 시 일부 서식이나 이미지가
          빠질 수 있습니다.
        </p>
        <Clip
          label="서식 본문"
          text={body}
          html={renderEdition(a, m.images).html}
        />
        <div className="bar mt-3">
          {[...Object.keys(m.texts), ...m.images.map((i) => i.name)].map(
            (name) => (
              <a key={name} href={file(name)} download>
                {name}
              </a>
            ),
          )}
          <a href={file("html")} download>
            HTML
          </a>
        </div>
        <p className="whitespace-pre-wrap">{m.texts["발행안내.txt"]}</p>
      </details>
    </>
  );
}
