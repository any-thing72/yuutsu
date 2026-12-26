import { identify } from "../../../../lib/auth";
import { sql } from "../../../../lib/db";
import { renderEdition } from "../../../../lib/edition";
import { archive, packageFor, packageFiles } from "../../../../lib/package";
import { z } from "zod";
function send(name: string, data: Uint8Array | string, inline = false) {
  const content =
    typeof data === "string"
      ? data
      : new ReadableStream<Uint8Array>({
          pull(controller) {
            const end = Math.min(offset + 65536, data.byteLength);
            if (offset < end) controller.enqueue(data.subarray(offset, end));
            offset = end;
            if (offset === data.byteLength) controller.close();
          },
        });
  let offset = 0;
  return new Response(content, {
    headers: {
      "Content-Type": name.endsWith(".png")
        ? "image/png"
        : name.endsWith(".zip")
          ? "application/zip"
          : name.endsWith(".txt")
            ? "text/plain; charset=utf-8"
            : "application/octet-stream",
      "Content-Disposition":
        (inline ? "inline" : "attachment") +
        "; filename*=UTF-8''" +
        encodeURIComponent(name.split("/").at(-1)!),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
const missing = () =>
  new Response("승인된 최신 원고를 확인하세요.", { status: 404 });
export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  if (!(await identify())) return missing();
  const { id } = await params;
  const q = new URL(req.url).searchParams;
  if (id === "batch") {
    const items = q.getAll("item").map((item) => {
      const [id, revision] = item.split(":");
      return { id, revision };
    });
    if (
      !items.length ||
      items.length > 10 ||
      new Set(items.map((r) => r.id)).size !== items.length ||
      !items.every(
        (r) =>
          z.uuid().safeParse(r.id).success &&
          z.uuid().safeParse(r.revision).success,
      )
    )
      return new Response("서로 다른 기사를 1~10편 선택하세요.", {
        status: 400,
      });
    const data = await archive(items, true);
    return data ? send("네이버 발행 패키지.zip", data) : missing();
  }
  if (!z.uuid().safeParse(id).success) return missing();
  const file = q.get("file") || "zip",
    revision = q.get("revision") || undefined;
  if (file === "zip") {
    const data = await archive([{ id, revision }]);
    return data ? send("네이버-" + id + ".zip", data) : missing();
  }
  const m = await packageFor(id, revision);
  if (!m) return missing();
  if (file === "html" || file === "txt") {
    const [e] =
      await sql`select posts from exportable_naver where article_id=${id} and revision=${m.revision}`;
    if (!e) return missing();
    return file === "html"
      ? send("article.html", renderEdition(e.posts, m.images).doc)
      : send(
          "article.txt",
          ["제목.txt", "미리보기.txt", "본문.txt", "참고문헌.txt"]
            .map((k) => m.texts[k])
            .filter(Boolean)
            .join("\n\n"),
        );
  }
  const key = file === "cover" ? "대표이미지.png" : file;
  const files = await packageFiles(id, m, key);
  return Object.hasOwn(files, key)
    ? send(key, files[key], q.get("view") === "1" && key.endsWith(".png"))
    : missing();
}
