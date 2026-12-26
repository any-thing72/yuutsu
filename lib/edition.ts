import type { Edition } from "./naver";

const esc = (s: string) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
export function renderEdition(
  a: Edition,
  images: { index: number; name: string }[] = [],
) {
  const refs = a.refs
    .map((r) => [r.title, r.location, r.url].filter(Boolean).join(" · "))
    .join("\n");

  const html =
    a.blocks
      .map((b, i) => {
        const text = esc(b.text),
          lines = text.split("\n");
        const source = b.source
          ? "<p><small>" + esc(b.source) + "</small></p>"
          : "";
        let part = "";
        const refs = images.filter((img) => img.index === i);
        if (refs.length)
          part = refs
            .map((img) => `<img src="${esc(img.name)}" alt="${esc(b.type)}">`)
            .join("");
        else if (["표", "비교", "차트"].includes(b.type)) {
          part =
            "<table>" +
            lines
              .map(
                (l) =>
                  "<tr>" +
                  l
                    .split("|")
                    .map((cell) => "<td>" + cell + "</td>")
                    .join("") +
                  "</tr>",
              )
              .join("") +
            "</table>";
        } else if (b.type === "목록")
          part =
            "<ul>" + lines.map((l) => "<li>" + l + "</li>").join("") + "</ul>";
        else {
          const tag =
            (
              {
                소제목: "h2",
                인용: "blockquote",
                정의: "strong",
                "그림 설명": "figcaption",
                참고문헌: "small",
                문단: "p",
              } as Record<string, string>
            )[b.type] || "p";
          part = `<${tag}>${lines.join("<br>")}</${tag}>`;
        }
        return part + source;
      })
      .join("\n") +
    (refs
      ? "<h2>참고문헌</h2><p>" + esc(refs).replaceAll("\n", "<br>") + "</p>"
      : "");
  return {
    html,
    doc:
      '<!doctype html><html lang="ko"><meta charset="utf-8"><title>' +
      esc(a.title) +
      "</title><body><h1>" +
      esc(a.title) +
      "</h1>" +
      html +
      "</body></html>",
  };
}
