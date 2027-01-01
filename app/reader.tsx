import {readerEdition,releaseTitle} from "../lib/editions"
import { cookies } from "next/headers";
import { excludedBrowser } from "../lib/traffic";
import { gaSettings } from "../lib/ga-settings";
import { Measurement, StopMeasurement } from "./measurement";
import { pageId, sections } from "../lib/visitor";
import { ResearchPlot } from "./research-plot";
import { Privacy } from "./privacy";
import { siteOrigin } from "../lib/site";
import { ArticleLink } from "./article-link";
import { ArticleFigure } from "./article-figure";
import { Clip, NaverLink, Count } from "./clipboard";
import { Library, Connections } from "./library";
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
import { Comments } from "./comments";
import { Episode, SeriesList, Works, Press } from "./archive";
import { menu, minute, section } from "../lib/magazine";
import {markets,marketFor,workNotes} from "../lib/releases"
const category = (name: string) =>
  "/articles?category=" + encodeURIComponent(name);
function Brand() {
  return (
    <Link href="/" className="brand">
      <b>마나자시</b>
      <span>MANAZASHI</span>
    </Link>
  );
}
function Meta({ a }: { a: Article }) {
  return (
    <div className="meta">
      <span>
        {minute(a.category) ? "1분 만화학 · " : ""}
        {a.category}
        {a.count ? " · 댓글 " + a.count : ""}
      </span>
      {!a.locked && (
        <small>
          <Clock3 size={15} strokeWidth={1.7} />
          {minute(a.category)
            ? 1
            : Math.max(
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
          {!a.cover && <p>{workNotes(a)[0]?.text || a.summary || a.blocks[0]?.text.slice(0, 90)}</p>}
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
      : (await relatedCards(article.id, article.category))
          .filter((r) => !r.paid)
          .map((r) => ({
            id: r.id,
            title: releaseTitle(r.title),
            category: r.category,
            paid: r.paid,
            locked: r.paid,
            minutes: minute(r.category) ? 1 : Number(r.minutes),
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
      return <img src={b.text} alt={b.source || "편집 삽화"} />;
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
  const detail = page === "article";
  if (detail && !z.uuid().safeParse(id).success) notFound();
  // The public projection can start immediately for anonymous readers.
  const editor=identify();
  const [uid, rows] = await Promise.all([
    member(),
    process.env.DATABASE_URL && page !== "about" && page !== "privacy"
      ? editor.then((actor) =>
          catalog(null, !!actor, detail ? id : undefined),
        )
      : [],
  ]);
  const skipStats=process.env.VERCEL_ENV!=="production" || !!(await editor) || (await cookies()).has("editor") || (!!uid && uid===process.env.ADMIN_USER_ID) || await excludedBrowser() || "preview" in q || "draft" in q;
  const extra = ["account", "series"].includes(page);
  const all: Article[] = [
    ...rows
      .filter((r) => !r.paid)
      .map((r) => ({
        ...readerEdition(r.data),
        date: r.published_at.toLocaleDateString("ko", {
          timeZone: "Asia/Seoul",
        }),
        count: Number(r.comments),
        tags: r.tags,
        paid: r.paid,
        linked: r.linked,
        minutes: minute(r.data.category) ? 1 : Number(r.minutes),
      })),
  ];
  const a = page === "article" ? all.find((x) => x.id === id) : undefined,
    hero = all[0],
    term = q.q?.trim() || "";
  const news=page==="articles"&&q.category==="뉴스"
  const market=news&&(q.market==="jp"||q.market==="kr")?q.market:"all"
  const matches = detail
    ? []
    : all.filter(
        (x) =>
          (market==="all"||marketFor(x)===market)&&
          (!q.category ||
            x.category === q.category ||
            section(x.category) === q.category) &&
          [x.title, x.tags, x.category, ...workNotes(x).map(n=>n.text), ...x.blocks.map((b) => b.text)]
            .join(" ")
            .toLowerCase()
            .includes(term.toLowerCase()),
      );
  const limit = Math.max(9, Number(q.limit) || 9);
  if (
    (page &&
      !extra &&
      !["privacy", "policy", "about", "articles", "article", "search"].includes(
        page,
      )) ||
    (page === "article" && !a) ||
    path.length > (extra || page === "article" ? 2 : 1)
  )
    notFound();
  const [record] =
    a && uid
      ? await sql`select exists(select from bookmarks where user_id=${uid} and article=${a.id}) saved,(select position from reading_history where user_id=${uid} and article=${a.id}) pos`
      : [];
  // Keep article reads sequential so a single detail request does not exhaust
  // the serverless pool while streaming multiple independent subtrees.
  const detailParts = a && {
    press: await Press({id:a.id}),
    works: await Works({id:a.id}),
    episode: await Episode({id:a.id}),
    connections: await Connections({id:a.id}),
    related: await Related({article:a,items:all}),
    comments: await Comments({article:a.id,uid,q}),
  };
  return (
    <>
      {skipStats && <StopMeasurement />}
      {!skipStats && !gaSettings().reason && (!page || page==="about") && <Measurement />}
      <header>
        <div className="wrap mast">
          <Brand />
          <nav>
            {menu.map((n) => (
              <Link
                prefetch={false}
                className={
                  (page === "series"
                    ? "1분 만화학"
                    : section(a?.category || q.category)) === n
                    ? "current"
                    : ""
                }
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
      </header>
      <main
        className="wrap"
        data-editor={skipStats ? "yes" : undefined}
      >
        {!id && sections.includes(page || "") && (
          <Count id={pageId(sections.indexOf(page || ""))} />
        )}
        {(page === "series" ||
          (page === "articles" && section(q.category) === "1분 만화학")) && (
          <>
            <h1 className="pageTitle">1분 만화학</h1>
            <div className="tabs">
              {["1분 만화학", "비평 이론", "창작"].map((x) => (
                <Link
                  className={
                    page === "articles" && q.category === x ? "current" : ""
                  }
                  key={x}
                  href={category(x)}
                >
                  {x === "1분 만화학" ? "전체" : x}
                </Link>
              ))}
              <Link
                className={page === "series" ? "current" : ""}
                href="/series"
              >
                시리즈
              </Link>
            </div>
            {page === "articles" && q.category === "1분 만화학" && (
              <SeriesList />
            )}
          </>
        )}
        {extra && <Library {...{ uid, page, id, all, q }} />}
        {!page && (
          <section className="opening">
            <div>
              <small>일본 만화 전문 웹 매거진</small>
              <h1>
                만화를 바라보는
                <br />
                새로운 시선<span>.</span>
              </h1>
              {hero ? (
                <Link className="read" href={"/article/" + hero.id}>
                  {hero.title}
                  <ArrowRight size={20} />
                </Link>
              ) : (
                <p>첫 기사를 준비하고 있습니다.</p>
              )}
            </div>
            <img
              src="/neighborhood.webp"
              width="1536"
              height="1024"
              fetchPriority="high"
              alt="햇살이 비치는 일본 주택가의 골목 · AI 편집 삽화"
            />
          </section>
        )}
        {!page && hero && (
          <>
            {menu.map((n) => {
              const items = all.filter((x) => section(x.category) === n);
              return items.length ? (
                <section key={n}>
                  <div className="section">
                    <h2>{n}</h2>
                    <Link href={category(n)}>전체 보기 →</Link>
                  </div>
                  <Grid items={items.slice(0, 3)} />
                </section>
              ) : null;
            })}
          </>
        )}
        {(page === "articles" || page === "search") && (
          <>
            {section(q.category) !== "1분 만화학" && (
              <h1 className="pageTitle">
                {page === "search"
                  ? "통합 검색"
                  : menu.includes(q.category)
                    ? q.category
                    : "전체 기사"}
              </h1>
            )}
            {news&&<nav className="tabs news-markets" aria-label="발매 지역">
              {Object.entries(markets).map(([key,label])=><Link key={key} prefetch={false} aria-current={key===market?"page":undefined} className={key===market?"current":""} href={category("뉴스")+(key==="all"?"":"&market="+key)}>{label}</Link>)}
            </nav>}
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
              <p>{market==="all"?"일치하는 기사가 없습니다.":"아직 "+markets[market]+" 소식이 없습니다."}</p>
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
              {!a.locked && <Count id={a.id} content />}

              <h1>{a.title}</h1>
              <div className="dateline">
                {a.date} 발행{" "}
                <Clip
                  label="기사 주소"
                  text={siteOrigin + "/article/" + a.id}
                />
              </div>
              {detailParts?.press}
              {a.locked && <small>미리보기 · 전체 {a.minutes}분 읽기</small>}
              {a.cover && (
                <img fetchPriority="high" src={a.cover} alt="편집 삽화" />
              )}
              {a.blocks.map((b, i) => (
                <div key={i} id={"block-" + i}>
                  <Content b={b} />
                </div>
              ))}
              {workNotes(a).map(note=><aside className="work-note" key={note.name}>
                <h2>작품 소개 · {note.name}</h2>
                <p>{note.text}</p>
                <a href={note.url} target="_blank" rel="noreferrer">공식 작품 소개 ↗</a>
              </aside>)}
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
              {detailParts?.works}
              {detailParts?.episode}
              {detailParts?.connections}
            </article>
            {detailParts?.related}
            {detailParts?.comments}
          </>
        )}
        {page === "privacy" && <Privacy uid={uid} result={q.result} />}
        {page === "policy" && (
          <article>
            <h1>댓글 및 이용정책</h1>
            <p>
              비회원도 질문과 의견을 남길 수 있습니다. 결말과 주요 반전은
              스포일러로 표시하세요. 개인정보, 광고 링크, 반복 게시, 차별과
              괴롭힘, 무단 복제는 금지합니다.
            </p>
            <p>
              신고와 스팸 의심 표시는 편집국이 직접 검토합니다. 위반 시
              숨김·삭제 또는 7일 작성 제한을 적용할 수 있습니다. 이의 신청과
              이미지 삭제 요청은 개인정보처리방침의 연락처로 받습니다.
            </p>
            <p>
              비회원은 작성 비밀번호로, 회원은 로그인 후 관리하세요. 탈퇴 전
              필요한 댓글을 삭제하세요. 공감은 최근 30일 기준입니다.
            </p>
          </article>
        )}
        {page === "about" && (
          <article>
            <h1 id="intro">
              마나자시 <small lang="ja">まなざし</small>
            </h1>
            <p>만화를 바라보는 새로운 시선.</p>
            <p>
              마나자시는 일본 만화의 표현과 문화, 출판 산업을 다루는 한국어 웹
              매거진입니다. 한 칸에 담긴 시간부터 한 권이 독자에게 닿기까지,
              만화를 읽고 만드는 사람들의 질문을 따라갑니다.
            </p>
            <h2 id="principles">편집 원칙</h2>
            <p>
              일본과 한국의 공식 발표, 연구서와 공개 문헌을 대조합니다. 확인한
              사실과 해석을 구분하고 자료와 한계를 밝힙니다. 소개 자료만 본
              작품은 그렇게 표시합니다.
            </p>
            <p>
              자료 정리와 집필, 검증에는 AI를 활용합니다. 출판사 공식 일정에서 발매일과 권수를 확인한 일본 만화 신간 발매 예정 소식은 웹에 자동 공개합니다. 그 외 원고는 편집자가 승인한 버전만 발행합니다. 이미지 이용 범위와 권리자를 확인하고 오류를 발견하면
              다시 검증한 뒤 정정합니다.
            </p>
          </article>
        )}
      </main>
      <footer className="wrap reader-footer">
        <div className="footer-name">
          <Link prefetch={false} href="/">
            {media}
          </Link>
          <small>
            © {new Date().getFullYear()} {media} ·{" "}
            <span lang="ja">まなざし</span>
          </small>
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
            편집 원칙 읽기
          </Link>
          <Link href="/policy">댓글 및 이용정책</Link>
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
