import {cookies} from "next/headers";
import {pageId,sections} from "../lib/visitor";
import {ResearchPlot} from "./research-plot";
import { Privacy } from "./privacy";
import { siteOrigin } from "../lib/site";
import { ArticleLink } from "./article-link";
import { ArticleFigure } from "./article-figure";
import { Clip, NaverLink, Count } from "./clipboard";
import { Library, Connections } from "./library";
import { Suspense } from "react";
import { z } from "zod";
import { member, catalog, relatedCards } from "../lib/members";
import { identify } from "../lib/auth";
import { readerAction } from "./member-actions";
import { Reading } from "./reading";
import { BookMarked, Bookmark, Rss } from "lucide-react";
import Link from "next/link";
import { ArrowRight, Clock3, Search, ChevronRight } from "lucide-react";
import { notFound } from "next/navigation";
import { Article, Block, media } from "../lib/model";
import { sql, local, settings } from "../lib/db";
import { preview } from "../lib/preview";
const category = (name: string) =>
  "/articles?category=" + encodeURIComponent(name);
function Brand() {
  return (
    <Link prefetch={false} href="/" className="brand">
      <svg viewBox="0 0 42 40" width="41" fill="currentColor" aria-hidden>
        <path d="M20 36C16 28 1 29 1 10c13 2 19 10 19 26M22 36C26 28 41 29 41 10 28 12 22 20 22 36M21 24Q11 13 21 1Q31 13 21 24" />
      </svg>
      {media}
    </Link>
  );
}
function Meta({ a }: { a: Article }) {
  return (
    <div className="meta">
      <span>
        {a.category}
        {a.paid ? " · 유료" : ""}
      </span>
      {!a.locked && (
        <small>
          <Clock3 size={15} strokeWidth={1.7} />
          {Math.max(
            1,
            a.minutes ||
              Math.ceil(a.blocks.map((b) => b.text).join("").length / 460),
          )}
          분 읽기
        </small>
      )}
    </div>
  );
}
function Grid({ items }: { items: Article[] }) {
  return (
    <div className="stories">
      {items.map((a) => (
        <ArticleLink id={a.id} paid={a.paid} key={a.id}>
          {a.cover && (
            <img loading="lazy" decoding="async" alt="" src={a.cover} />
          )}
          <Meta a={a} />
          <h3>{a.title}</h3>
          {!a.cover && <p>{a.summary || a.blocks[0]?.text.slice(0, 90)}</p>}
        </ArticleLink>
      ))}
    </div>
  );
}
async function Related({
  article,
  items,
}: {
  article: Article;
  items: Article[];
}) {
  const cards =
    items.length > 1
      ? items
          .filter((x) => x !== article)
          .sort(
            (x, y) =>
              Number(y.category === article.category) -
              Number(x.category === article.category),
          )
          .slice(0, 3)
      : (await relatedCards(article.id, article.category)).map((r) => ({
          id: r.id,
          title: r.title,
          category: r.category,
          paid: r.paid,
          locked: r.paid,
          minutes: Number(r.minutes),
          summary: r.summary,
          cover: r.cover,
          blocks: [],
          refs: [],
        }));
  return cards.length ? (
    <>
      <div className="section">
        <h2>관련 기사</h2>
      </div>
      <Grid items={cards} />
    </>
  ) : null;
}
export function Content({ b }: { b: Block }) {
  const lines = b.text.split("\n");
  switch (b.type) {
    case "소제목":
      return <h2>{b.text}</h2>;
    case "이미지":
      return <img src={b.text} alt="편집 삽화" />;
    case "그림 설명":
    case "참고문헌":
      return <small>{b.text}</small>;
    case "목록":
      return (
        <ul className="list-disc pl-6">
          {lines.map((v, i) => (
            <li key={i}>{v}</li>
          ))}
        </ul>
      );
    case "인용":
    case "정의":
      return <blockquote>{b.text}</blockquote>;
    case "과정도":
    case "비교":
    case "표":
      return <ArticleFigure block={b} />;
    case "인터랙티브":
      return (
        <figure>
          {lines.map((l, i) => {
            const [name, ...rest] = l.split("|");
            return (
              <details key={i}>
                <summary>{name}</summary>
                {rest.join(" · ")}
              </details>
            );
          })}
          <small>{b.source}</small>
        </figure>
      );
    case "연구 시각화":
    case "개념도":
      return (
        <div className="overflow-auto">
          <ResearchPlot lines={lines} source={b.source} />
          <table>
            <tbody>
              {lines.map((l, i) => (
                <tr key={i}>
                  {l.split("|").map((v, j) => (
                    <td key={j}>{v}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <small>{b.source}</small>
        </div>
      );
    case "차트": {
      const points = lines.map((l) => l.split("|"));
      const max = Math.max(1, ...points.map((p) => Math.abs(+p[1])));
      return (
        <figure>
          {points.map(([k, v], i) => (
            <div key={i}>
              {k} {v}
              <div
                style={{
                  width: (Math.abs(+v) * 100) / max + "%",
                  height: 8,
                  background: "#276448",
                }}
              />
            </div>
          ))}
          <small>{b.source}</small>
        </figure>
      );
    }
    default:
      return <p>{b.text}</p>;
  }
}
export default async function Reader({
  path,
  q,
}: {
  path: string[];
  q: Record<string, string>;
}) {
  const [page, id] = path;
  const sample = local && process.env.LOCAL_PREVIEW === "1";
  const detail = page === "article";
  const demo = sample && detail && preview.some((item) => item.id === id);
  if (detail && !demo && !z.uuid().safeParse(id).success) notFound();
  // The public projection can start immediately for anonymous readers.
  const [{ categories }, uid, rows] = await Promise.all([
    settings(),
    member(),
    process.env.DATABASE_URL && page !== "about" && page !== "privacy" && !demo
      ? identify().then((actor) =>
          catalog(null, !!actor, detail ? id : undefined),
        )
      : [],
  ]);
  const extra = ["account", "features", "concepts", "books"].includes(page);
  const all: Article[] = [
    ...rows.map((r) => ({
      ...r.data,
      paid: r.paid,
      linked: r.linked,
      minutes: Number(r.minutes),
    })),
    ...(sample && (!detail || demo) ? preview : []),
  ];
  const a = page === "article" ? all.find((x) => x.id === id) : undefined,
    hero = all[0],
    term = q.q?.trim() || "";
  const matches = detail
    ? []
    : all.filter(
        (x) =>
          (!q.category || x.category === q.category) &&
          [x.title, x.category, ...x.blocks.map((b) => b.text)]
            .join(" ")
            .toLowerCase()
            .includes(term.toLowerCase()),
      );
  const limit = Math.max(9, Number(q.limit) || 9);
  if (
    (page &&
      !extra &&
      !["privacy", "about", "articles", "article", "search"].includes(page)) ||
    (page === "article" && !a) ||
    path.length > (extra || page === "article" ? 2 : 1)
  )
    notFound();
  const [record] =
    a && uid
      ? await sql`select exists(select from bookmarks where user_id=${uid} and article=${a.id}) saved,(select position from reading_history where user_id=${uid} and article=${a.id}) pos`
      : [];
  return (
    <>
      <header>
        <div className="wrap mast">
          <Brand />
          <nav>
            {categories.map((n) => (
              <Link
                prefetch={false}
                className={q.category === n ? "current" : ""}
                key={n}
                href={category(n)}
              >
                {n}
              </Link>
            ))}
          </nav>
          <div className="tools">
            <Link prefetch={false} href="/account" aria-label="내 서재">
              <BookMarked size={21} strokeWidth={1.65} />
            </Link>
            <Link prefetch={false} href="/search" aria-label="검색">
              <Search size={24} strokeWidth={1.8} />
            </Link>
          </div>
        </div>
        <div className="wrap subnav">
          <Link prefetch={false} href="/features">
            기획 특집
          </Link>
          <Link prefetch={false} href="/books">
            월간 교양서
          </Link>
          <Link prefetch={false} href="/concepts">
            개념 사전
          </Link>
        </div>
      </header>
      <main className="wrap" data-editor={(await cookies()).has("editor")?"yes":undefined}>
        {(!id || page==="concepts") && sections.includes(page||"") && <Count id={pageId(sections.indexOf(page||""))} />}
        {extra && <Library {...{ uid, page, id, all, q }} />}
        {!page &&
          (hero ? (
            <>
              <ArticleLink
                featured
                paid={hero.paid}
                id={hero.id}
                className={"hero " + (!hero.cover ? "plain" : "")}
              >
                {hero.cover && (
                  <img fetchPriority="high" src={hero.cover} alt="" />
                )}
                <div>
                  <Meta a={hero} />
                  <h1>{hero.title}</h1>
                  <p>
                    {hero.summary ||
                      hero.blocks
                        .find((b) => b.type === "문단")
                        ?.text.slice(0, 130)}
                  </p>
                  <span className="read">
                    기사 읽기 <ArrowRight size={20} />
                  </span>
                </div>
              </ArticleLink>
              {all.length > 1 && (
                <>
                  <div className="section">
                    <h2>최신 기사</h2>
                    <Link prefetch={false} href="/articles">
                      전체 보기 <ChevronRight size={17} />
                    </Link>
                  </div>
                  <Grid items={all.slice(1, 4)} />
                </>
              )}
            </>
          ) : (
            <p className="py-24">아직 발행된 기사가 없습니다.</p>
          ))}
        {(page === "articles" || page === "search") && (
          <>
            <h1 className="pageTitle">
              {page === "search" ? "기사 검색" : q.category || "전체 기사"}
            </h1>
            {page === "search" && (
              <form className="search">
                <input
                  name="q"
                  placeholder="궁금한 주제나 용어를 입력하세요"
                  aria-label="검색어"
                  defaultValue={term}
                  autoFocus
                />
                <button aria-label="검색">
                  <Search />
                </button>
              </form>
            )}
            {matches.length ? (
              <Grid items={matches.slice(0, limit)} />
            ) : (
              <p>일치하는 기사가 없습니다.</p>
            )}
            {limit < matches.length && (
              <Link
                prefetch={false}
                className="read"
                href={
                  "?" + new URLSearchParams({ ...q, limit: String(limit + 9) })
                }
              >
                더 보기
              </Link>
            )}
          </>
        )}
        {a && (
          <>
            <article>
              <div className="flex items-center justify-between">
                <Meta a={a} />
                {uid ? (
                  <form action={readerAction}>
                    <input name="id" type="hidden" value={a.id} />
                    <button
                      className="flex gap-2 items-center cursor-pointer text-sm"
                      name="op"
                      value={record?.saved ? "remove" : "save"}
                    >
                      <Bookmark
                        size={18}
                        fill={record?.saved ? "currentColor" : "none"}
                      />
                      {record?.saved ? "북마크 해제" : "북마크"}
                    </button>
                  </form>
                ) : (
                  <Link
                    prefetch={false}
                    href="/account"
                    aria-label="로그인 후 북마크"
                  >
                    <Bookmark size={19} />
                  </Link>
                )}
              </div>
              {uid && !a.locked && (
                <Reading id={a.id} resume={q.resume ? record?.pos || 0 : 0} />
              )}
              <Count id={a.id} content />

              <h1>{a.title}</h1>
              {a.locked && <small>미리보기 · 전체 {a.minutes}분 읽기</small>}
              {a.cover && (
                <img fetchPriority="high" src={a.cover} alt="편집 삽화" />
              )}
              {a.blocks.map((b, i) => (
                <div key={i} id={"block-" + i}>
                  <Content b={b} />
                </div>
              ))}
              <div data-end />
              {a.linked && <NaverLink id={a.id} />}
              {!a.locked && (
                <div className="refs">
                  <strong>참고문헌</strong>
                  {a.refs.map((r, i) => (
                    <div key={i} id={"ref-" + (i + 1)}>
                      {i + 1}.{" "}
                      {r.url ? (
                        <a href={r.url} target="_blank" rel="noreferrer">
                          {r.title} ↗
                        </a>
                      ) : (
                        r.title
                      )}{" "}
                      {r.location}
                    </div>
                  ))}
                </div>
              )}
              <Suspense fallback={null}>
                <Connections id={a.id} />
              </Suspense>
            </article>
            <Suspense fallback={null}>
              <Related article={a} items={all} />
            </Suspense>
          </>
        )}
        {page === "privacy" && <Privacy uid={uid} result={q.result} />}
        {page === "about" && (
          <article>
            <h1 id="intro">{media}</h1>
            <p>
              우울과 정신건강에 관한 연구를 한 번에 한 가지 질문으로 읽는 디지털
              교양 매거진입니다.
            </p>
            <p>
              통계학을 전공한 독립 미디어 편집자가 운영합니다. 운영자는
              의료인이나 정신건강 치료 전문가가 아닙니다.
            </p>
            <h2 id="principles">편집 원칙</h2>
            <p>
              논문과 전문서적에서 잘 알려지지 않은 개념을 찾습니다. 연구가
              확인한 사실과 아직 알 수 없는 부분을 구분하고, 독자가 근거를 직접
              확인할 수 있도록 출처를 밝힙니다.
            </p>
            <p>
              자료 조사와 초안 작성, 삽화 제작에 AI를 활용합니다. 운영자가
              검토하고 승인한 글만 발행합니다. AI 검증은 의료 전문가의 감수를
              대신하지 않습니다.
            </p>
            <h2>검증과 정정</h2>
            <p>
              연구 설계와 표본, 측정 방법, 불확실성, 정정과 철회 여부를
              살핍니다. 주요 주장을 원문과 대조하고 서로 다른 연구에서 결론이
              엇갈리는 지점을 설명합니다.
            </p>
            <p>
              전문가 감수를 거친 글에는 감수자와 검토 범위를 표시합니다. 별도
              표시가 없는 글에는 전문가 감수가 없습니다. 중대한 오류는 공개를
              중단하고 재검증한 뒤 정정 내용과 날짜를 기사에 남깁니다.
            </p>
            <h2>글과 자료의 이용</h2>
            <p>
              링크 공유와 출처를 밝힌 적법한 인용을 환영합니다. 전문 복제와
              재배포는 별도 허가가 필요합니다. 인용한 논문과 그림에는 각
              원저작자의 이용 조건이 적용됩니다.
            </p>
            <p>개인별 진단이나 치료 조언을 제공하지 않습니다.</p>
          </article>
        )}
      </main>
      <footer className="wrap reader-footer">
        <div className="footer-name">
          <Link prefetch={false} href="/">
            {media}
          </Link>
          <small>
            © {new Date().getFullYear()} {media}
          </small>
          {sample && <small>로컬 미리보기용 예시 글 포함</small>}
        </div>
        <div
          className="footer-links"
          role="navigation"
          aria-label="서비스 안내"
        >
          <Link prefetch={false} href="/about#intro">
            소개
          </Link>
          <Link prefetch={false} href="/about#principles">
            편집 원칙
          </Link>
          <Link prefetch={false} href="/privacy">
            개인정보처리방침
          </Link>
          <Link prefetch={false} href="/privacy#settings">
            개인정보 설정
          </Link>
          <span className="footer-feed">
            <a href="/rss.xml">
              <Rss size={16} aria-hidden="true" />
              RSS 구독
            </a>
            <Clip label="RSS 주소" text={siteOrigin + "/rss.xml"} />
          </span>
        </div>
      </footer>
    </>
  );
}
