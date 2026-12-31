import sharp from "sharp";
import type { Block } from "./model";
import { readFile } from "node:fs/promises";
import path from "node:path";

const width = 1080,
  margin = 48,
  inner = width - margin * 2;
const fontfile = path.resolve("fonts/Korean.otf");
type Layer = import("sharp").OverlayOptions;
type Row = { layers: Layer[]; height: number };
async function label(value: string, w: number, size = 48, color = "#182f27") {
  const escaped = value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
  const { data, info } = await sharp({
    text: {
      text: `<span foreground="${color}">${escaped}</span>`,
      font: "Noto Sans CJK KR " + size,
      fontfile,
      width: w,
      wrap: "word-char",
      spacing: 14,
      rgba: true,
    },
  })
    .png()
    .toBuffer({ resolveWithObject: true });
  return { input: data, height: info.height };
}
function rect(
  w: number,
  h: number,
  color: string,
  left: number,
  top: number,
): Layer {
  return {
    input: { create: { width: w, height: h, channels: 4, background: color } },
    left,
    top,
  };
}
async function cells(
  fields: string[],
  header = false,
  ratio?: number,
): Promise<Row> {
  const layers: Layer[] = [];
  let height = 0;
  const w = Math.floor((inner - 32 * (fields.length - 1)) / fields.length);
  for (const [i, s] of fields.entries()) {
    if (!s.trim()) continue;
    const l = await label(s, w, 48, header ? "#225942" : "#182f27");
    layers.push({ input: l.input, left: margin + i * (w + 32), top: 30 });
    height = Math.max(height, l.height);
  }
  height += 60;
  if (header) layers.unshift(rect(width, height, "#e4eee6", 0, 0));
  if (ratio !== undefined) {
    layers.push(rect(inner, 18, "#dfe7df", margin, height - 4));
    if (ratio > 0)
      layers.push(
        rect(
          Math.max(1, Math.round(inner * ratio)),
          18,
          "#236348",
          margin,
          height - 4,
        ),
      );
    height += 42;
  }
  layers.push(rect(inner, 2, "#c8d5ca", margin, height - 2));
  return { layers, height };
}
export async function illustration(file: string) {
  if (!/^\/(?:print-[0-3]\.webp|panel-paths\.png)$/.test(file))
    throw Error("등록된 삽화를 확인하세요.");
  return readFile(path.join(process.cwd(), "public", file));
}
export async function renderVisual(b: Block, original?: Buffer) {
  if (original) return [await sharp(original).png().toBuffer()];
  const rows = b.text.split("\n").map((l) => l.split("|"));
  const chart = b.type === "차트",
    flow = b.type === "과정도",
    table = ["표", "비교"].includes(b.type) || (b.type === "연구 시각화" && b.source?.includes("그래프"));
  const peak = chart ? Math.max(...rows.map((r) => Number(r[1]))) : 0;
  if (chart && !Number.isFinite(peak)) throw Error("차트 수치를 확인하세요.");
  const source = b.source ? await label(b.source, inner, 43, "#40584b") : null;
  const footer = source ? source.height + 72 : 42;
  const pages: Buffer[] = [];
  const cols = Math.max(...rows.map((r) => r.length));
  const groups =
    table && cols > 2
      ? Array.from({ length: cols - 1 }, (_, i) => [0, i + 1])
      : [null];
  for (const group of groups) {
    const select = (r: string[]) => (group ? group.map((i) => r[i] ?? "") : r);
    const header =
      table && rows.length > 1 ? await cells(select(rows[0]), true) : null;
    let parts: Row[] = [],
      height = footer + (header?.height || 0);
    async function flush() {
      if (!parts.length) return;
      const layers: Layer[] = [];
      let y = 0;
      for (const row of header ? [header, ...parts] : parts) {
        layers.push(
          ...row.layers.map((l) => ({ ...l, top: y + (l.top || 0) })),
        );
        y += row.height;
      }
      if (source)
        layers.push({ input: source.input, left: margin, top: y + 34 });
      pages.push(
        await sharp({
          create: { width, height, channels: 3, background: "#fbfaf5" },
        })
          .composite(layers)
          .png()
          .toBuffer(),
      );
      parts = [];
      height = footer + (header?.height || 0);
    }
    for (const [i, r] of rows.entries()) {
      if (i === 0 && header) continue;
      const fields = select(r);
      const row = chart
        ? await cells(
            [r[0] + "　" + r[1]],
            false,
            peak ? Number(r[1]) / peak : 0,
          )
        : flow
          ? await cells([(i ? "↓\n" : "") + r.join("|")])
          : table
            ? await cells(fields)
            : await cells([fields.join(b.type === "개념도" ? " → " : "\n")]);
      if (height + row.height > 1770) await flush();
      parts.push(row);
      height += row.height;
    }
    await flush();
  }
  return pages;
}
