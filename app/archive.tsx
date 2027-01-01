import { pressOrigins } from "../lib/press";
import { sql } from "../lib/db";
import Link from "next/link";
export async function Episode({ id }: { id: string }) {
  const rows =
    await sql`select e.id,e.title,l.position,l.article,p.data->>'title' heading from collection_articles l join editorial_collections e on e.id=l.collection join published p on p.id=l.article where approved and not e.paid and not p.paid and published_at<=now() and collection in (select collection from collection_articles where article=${id}) order by e.id,l.position`;
  return (
    <>
      {rows
        .filter((r) => r.article === id)
        .map((r) => {
          const list = rows.filter((x) => x.id === r.id),
            i = list.indexOf(r);
          return (
            <section key={r.id} className="serial">
              <Link href={"/series/" + r.id}>
                {r.title} · {r.position}화
              </Link>
              <details>
                <summary>전체 목차</summary>
                {list.map((x) => (
                  <div key={x.article}>
                    <Link href={"/article/" + x.article}>
                      {x.position}. {x.heading}
                    </Link>
                  </div>
                ))}
              </details>
              {list[i - 1] && (
                <Link href={"/article/" + list[i - 1].article}>
                  ← 이전 편　
                </Link>
              )}
              {list[i + 1] && (
                <Link href={"/article/" + list[i + 1].article}>다음 편 →</Link>
              )}
            </section>
          );
        })}
    </>
  );
}
export async function SeriesList() {
  if (!process.env.DATABASE_URL) return null;
  const rows =
    await sql`select distinct e.id,e.title,e.intro from editorial_collections e join collection_articles l on l.collection=e.id join published p on p.id=l.article where approved and not e.paid and not p.paid and published_at<=now() and serial_state='연재'`;
  return rows.length ? (
    <>
      <div className="section">
        <h2>연재 중인 시리즈</h2>
        <Link href="/series">전체 보기</Link>
      </div>
      <div className="stories">
        {rows.map((x) => (
          <Link key={x.id} href={"/series/" + x.id}>
            <h3>{x.title}</h3>
            <p>{x.intro}</p>
          </Link>
        ))}
      </div>
    </>
  ) : null;
}
export async function Works({ id }: { id: string }) {
  const rows =
    await sql`select distinct e.* from manga_entities e join article_entities a on a.article=${id} and (a.entity=e.id or exists(select from manga_links where work=a.entity and related=e.id))`;
  return rows.length ? (
    <div className="refs">
      <strong>관련 작품과 인물</strong>
      {rows.map((e) => (
        <div key={e.id}>
          {e.kind} ·{" "}
          <Link href={"/search?q=" + encodeURIComponent(e.name)}>{e.name}</Link>{" "}
          {e.original}{" "}
          {Object.entries(e.facts).map(([k, v]) =>
            v && k!=="공개용 작품 소개" ? (
              <span key={k}>
                {" "}
                · {k} {String(v)}
              </span>
            ) : null,
          )}{" "}
          {e.official && (
            <a href={e.official} rel="noreferrer">
              공식 출처 ↗
            </a>
          )}{" "}
          {e.checked?.toISOString().slice(0, 10)}
        </div>
      ))}
    </div>
  ) : null;
}
export async function Press({ id }: { id: string }) {
  const [r] =
    await sql`select i.* from press_images i join articles a on a.id=i.article and a.version=i.version where i.article=${id} and i.approved`;
  return r && pressOrigins().includes(new URL(r.original).origin) ? (
    <figure>
      <img
        referrerPolicy="no-referrer"
        src={r.original}
        alt={r.work + " " + r.kind}
      />
      <figcaption>
        {r.work} · {r.credit} ·{" "}
        <a href={r.page} rel="noreferrer">
          이미지 출처 ↗
        </a>
      </figcaption>
    </figure>
  ) : null;
}
