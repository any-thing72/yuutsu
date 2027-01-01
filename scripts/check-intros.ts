// Read-only provider probe. No generated copy, DB access or article publication.
import { findIntro, magazineIndex } from "../lib/japanese-intros";
import { download, jump, kodansha } from "../lib/manga-feeds";
let index: Promise<string> | undefined;
for (const [title, slug] of [
  ["HAL FORMULA", "halformula"],
  ["ウラのレポート", "uranoreport"],
  ["グレイキースの魔界語訳録", "glaykeith"],
  ["カノンマスター", "cannonmaster"],
  ["ズレた解釈のぼくら", ""],
]) {
  const intro = await findIntro(
    slug ? jump : kodansha,
    title,
    slug ? "https://www.shonenjump.com/j/rensai/_list/" + slug + "/" : "",
    () => (index ??= download(magazineIndex)),
  );
  if (!intro) throw Error("작품 소개 확인 필요 · " + title);
  console.log(title, intro.url, intro.text.length);
  await new Promise((r) => setTimeout(r, 900));
}
