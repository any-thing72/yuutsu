import { createHash } from "node:crypto";
import { zipSync, strToU8 } from "fflate";
import { sql, json, Tx } from "./db";
import { renderVisual, illustration } from "./visual";
import type { Edition } from "./naver";
import type { Block } from "./model";

export const format = 1;
type ImageRef = {
  name: string;
  index: number;
  fingerprint: string;
  page: number;
  caption: string;
  source: string;
};
export type Manifest = {
  version: number;
  revision: string;
  images: ImageRef[];
  texts: Record<string, string>;
};
export const visualTypes = [
  "이미지",
  "표",
  "비교",
  "차트",
  "개념도",
  "과정도",
  "연구 시각화",
  "인터랙티브",
];
export function manuscript(a: Edition) {
  const paragraphs = a.blocks.flatMap((b, index) =>
    visualTypes.includes(b.type)
      ? []
      : [
          {
            index,
            type: b.type,
            text: [b.text, b.source].filter(Boolean).join("\n"),
          },
        ],
  );
  return {
    paragraphs,
    body: paragraphs.map((p) => p.text).join("\n\n"),
    refs: a.refs
      .map((r) => [r.title, r.location, r.url].filter(Boolean).join(" · "))
      .join("\n\n"),
  };
}
async function cacheImage(t: Tx, b: Block) {
  const original = b.type === "이미지" ? await illustration(b.text) : undefined;
  const fingerprint = createHash("sha256")
    .update(String(format))
    .update(original ?? json([b.type, b.text, b.source]))
    .digest("hex");
  const hits =
    await t`select page from naver_images where fingerprint=${fingerprint} order by page`;
  if (hits.length)
    return hits.map((r) => ({ fingerprint, page: Number(r.page) }));
  const buffers = await renderVisual(b, original);
  for (const [i, data] of buffers.entries())
    await t`insert into naver_images(fingerprint,page,png) values(${fingerprint},${i},${data})`;
  return buffers.map((_, page) => ({ fingerprint, page }));
}
async function build(t: Tx, a: Edition, version: number, revision: string) {
  const { body, refs, paragraphs } = manuscript(a);
  const images: ImageRef[] = [];
  const guide = [
    a.title,
    "원고 버전 " +
      version +
      " · " +
      a.category +
      " · " +
      (a.paid ? "유료" : "무료"),
    "상품 소개\n" + a.description,
    "본문과 참고문헌은 각각 붙여넣습니다. 아래 문단 번호는 본문 텍스트 블록 기준입니다.",
  ];
  let count = 0,
    number = 0,
    anchor = "본문 시작";
  if (a.cover) {
    const [ref] = await cacheImage(t, { type: "이미지", text: a.cover });
    images.push({
      ...ref,
      index: -1,
      name: "대표이미지.png",
      caption: "대표 삽화",
      source: "편집국 등록 이미지",
    });
    guide.push("대표이미지.png · 대표 삽화 · 편집국 등록 이미지");
  }
  for (const [index, b] of a.blocks.entries()) {
    if (!visualTypes.includes(b.type)) {
      number++;
      anchor =
        number +
        "번째 문단 「" +
        b.text.slice(0, 32) +
        (b.text.length > 32 ? "…" : "") +
        "」 다음";
      if (b.type !== "문단")
        guide.push(
          number + "번째 문단 · " + b.type + " · " + b.text.slice(0, 70),
        );
      continue;
    }
    const next = a.blocks[index + 1];
    const caption =
      next?.type === "그림 설명"
        ? next.text
        : b.type === "이미지"
          ? "편집 삽화"
          : b.type + " · " + b.text.split("\n")[0].split("|").join(" · ");
    const source =
      b.source ||
      (b.type === "이미지"
        ? "편집국 등록 이미지"
        : "개별 출처 미등록 · 발행 전 확인");
    const pages = await cacheImage(t, b);
    for (const ref of pages) {
      const name = "본문이미지/" + String(++count).padStart(2, "0") + ".png";
      images.push({ ...ref, index, name, caption, source });
      guide.push(
        name +
          " · " +
          anchor +
          "\n" +
          caption +
          (pages.length > 1
            ? " (" + (ref.page + 1) + "/" + pages.length + ")"
            : "") +
          "\n출처 · " +
          source,
      );
      anchor = name + " 다음";
    }
    if (b.type !== "이미지") guide.push("대체 텍스트용 원자료\n" + b.text);
  }
  if (!paragraphs.length) guide.push("텍스트 문단 없음");
  const texts: Record<string, string> = {
    "제목.txt": a.title,
    "본문.txt": body,
    "참고문헌.txt": refs,
    "발행안내.txt": guide.join("\n\n"),
  };
  if (a.paid) texts["미리보기.txt"] = a.preview;
  const manifest: Manifest = { version, revision, images, texts };
  await t`insert into naver_packages(article,version,revision,format,manifest) values(${a.id},${version},${revision},${format},${json(manifest)}::text::jsonb) on conflict(article) do update set version=excluded.version,revision=excluded.revision,format=excluded.format,manifest=excluded.manifest,generated=now()`;
  return manifest;
}
export async function packageFor(id: string, expected?: string) {
  return sql.begin(async (t) => {
    const lookup = async () =>
      (
        await t`select e.*,p.manifest from exportable_naver e left join naver_packages p on p.article=e.article_id and p.version=e.version and p.revision=e.revision and p.format=${format} where e.article_id=${id} for share of e`
      )[0];
    let row = await lookup();
    if (!row || (expected && row.revision !== expected)) return null;
    if (!row.manifest) {
      // Serialize cache misses only. The next request rechecks the committed manifest.
      await t`select pg_advisory_xact_lock(24994)`;
      row = await lookup();
      if (!row || (expected && row.revision !== expected)) return null;
    }
    return (
      (row.manifest as Manifest | undefined) ??
      (await build(t, row.posts, row.version, row.revision))
    );
  });
}
export async function packageFiles(id: string, m: Manifest, only?: string) {
  const files: Record<string, Uint8Array> = {};
  for (const [name, value] of Object.entries(m.texts))
    if (!only || name === only) files[name] = strToU8(value);
  const images = m.images.filter((img) => !only || img.name === only);
  if (images.length) {
    const rows =
      await sql`select fingerprint,page,png from naver_images where fingerprint in ${sql([...new Set(images.map((i) => i.fingerprint))])}`;
    for (const img of images) {
      const data = rows.find(
        (r) => r.fingerprint === img.fingerprint && r.page === img.page,
      );
      if (!data) throw Error("이미지 캐시 확인 필요");
      files[img.name] = data.png;
    }
  }
  if (
    !(
      await sql`select 1 from exportable_naver where article_id=${id} and revision=${m.revision}`
    ).length
  )
    throw Error("승인이 변경되었습니다.");
  return files;
}
export async function archive(
  items: { id: string; revision?: string }[],
  batch = false,
) {
  const files: Record<string, Uint8Array> = {};
  const revisions: string[] = [];
  for (const { id, revision } of items) {
    const m = await packageFor(id, revision);
    if (!m) return null;
    revisions.push(m.revision);
    const prefix = batch ? id + "-v" + m.version + "/" : "";
    for (const [key, value] of Object.entries(await packageFiles(id, m)))
      files[prefix + key] = value;
  }
  if (
    (
      await sql`select revision from exportable_naver where revision in ${sql(revisions)}`
    ).length !== items.length
  )
    return null;
  return zipSync(files, { level: 0 });
}
export async function pendingPackages() {
  const pending =
    await sql`select e.article_id from exportable_naver e where not exists(select 1 from naver_packages p where p.article=e.article_id and p.version=e.version and p.revision=e.revision and p.format=${format}) limit 10`;
  for (const r of pending)
    await packageFor(r.article_id).catch(() =>
      console.error("네이버 패키지 생성 실패", r.article_id),
    );
  await sql.begin(async (t) => {
    await t`select pg_advisory_xact_lock(24994)`;
    await t`delete from naver_images i where created<now()-interval '7 days' and not exists(select from naver_packages p cross join lateral jsonb_array_elements(p.manifest->'images') x where x->>'fingerprint'=i.fingerprint)`;
  });
}
