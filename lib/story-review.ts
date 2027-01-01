import type { Tx } from "./db";
import { z } from "zod";
import { sourceAllowed } from "./japanese-intros";

export async function reviewStory(
  t: Tx,
  id: string,
  approved: boolean,
  summary: string,
) {
  const [r] =
    await t`select input, output from agent_runs where id=${id} and input->>'kind'='jp_story' and status='검토 대기' for update`;
  if (!r) throw Error("이미 처리했거나 유효하지 않은 소개입니다.");
  if (approved) {
    const { work, name } = r.input;
    if (!sourceAllowed(r.output.url)) throw Error("출판사 주소를 확인하세요.");
    const text = z.string().trim().min(10).max(200).parse(summary);
    const [saved] =
      await t`insert into manga_entities(kind,name,original,official,checked,facts)
   values('작품',${name},${work},${r.output.url},current_date,${t.json({ "공개용 작품 소개": text })})
   on conflict(kind,name) do update set facts=manga_entities.facts||excluded.facts,official=excluded.official,checked=current_date
   where manga_entities.original=excluded.original and coalesce(manga_entities.facts->>'공개용 작품 소개','')=''
   and (manga_entities.official is null or manga_entities.official=excluded.official) returning id`;
    if (!saved)
      throw Error(
        "동명 작품이나 기존 소개가 있습니다. 작품 관리에서 직접 확인하세요.",
      );
  }
  await t`update agent_runs set status=${approved ? "승인" : "반려"} where id=${id}`;
}
