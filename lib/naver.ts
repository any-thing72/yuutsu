import {channelQuota} from "./daily-edition";
import { json, Tx } from "./db";
import { check, snapshot, enqueue, revoke } from "./editor";
import { Article } from "./model";
export type Edition = Article & {
  preview: string;
  description: string;
  paid: boolean;
};
export function naverUrl(value: string) {
  check(
    /^https:\/\/contents\.premium\.naver\.com\/[\w-]+\/[\w-]+\/(contents|products?)\/[\w-]+\/?$/.test(
      value,
    ),
    "네이버 프리미엄콘텐츠의 공개 게시물 또는 상품 주소를 확인하세요. 쿼리와 추적 코드는 제외하세요.",
  );
  return value;
}
export async function verified(t: Tx, id: string, v: number) {
  const [a] = await t`select * from articles where id=${id} for update`;
  const [f] =
    await t`select result from fact_checks where article_id=${id} and version=${v} order by created desc limit 1`;
  const [p] =
    await t`select * from content_access_policies where article=${id}`;
  check(
    a?.version === v &&
      ["검토 대기", "승인", "발행"].includes(a.status) &&
      f?.result.pass,
    "현재 원고의 검증이 필요합니다.",
  );
  check(!(f.result.help && p?.paid), "의료 이용 정보는 무료로 공개하세요.");
  if (f.result.sensitive || p?.risk === "전문가 검토")
    check(
      (
        await t`select 1 from expert_reviews where article=${id} and version=${v}`
      ).length,
      "전문가 감수가 필요합니다.",
    );
  return Boolean(p?.paid);
}
export async function prepare(
  t: Tx,
  id: string,
  v: number,
  revision: string,
  copy?: { preview: string; description: string },
) {
  const paid = await verified(t, id, v);
  const [old] =
    await t`select * from channel_posts where article_id=${id} and channel='naver'`;
  check(
    (old?.revision || "") === revision &&
      !old?.posted_at &&
      !(
        await t`select 1 from editorial_approvals where article_id=${id} and channel='naver' and revoked is null`
      ).length,
    "승인 또는 원고가 변경되었습니다. 새로고침하세요.",
  );
  const a = (await snapshot(t, id)) as Edition;
  const body = a.blocks
    .filter((b) => ["문단", "정의", "인용"].includes(b.type))
    .map((b) => b.text)
    .join("\n");
  const limit = Math.min(300, Math.floor(body.length * 0.45));
  const preview =
    copy?.preview ??
    (body.split("\n")[0].length <= limit ? body.split("\n")[0] : "");
  const description = copy?.description ?? a.title;
  check(
    preview.length <= limit && (!preview || body.includes(preview)),
    "미리보기는 본문에서 연속된 문장을 그대로 발췌하세요. 최대 " + limit + "자",
  );
  check(
    description.length > 0 &&
      description.length <= 200 &&
      !description
        .match(/\d+(?:[.,]\d+)*/g)
        ?.some((n) => !JSON.stringify([a.title, body]).includes(n)),
    "소개는 200자 이내로 원문 수치만 사용하세요.",
  );
  const data = { ...a, paid, preview, description };
  await t`insert into channel_posts(article_id,channel,version,posts) values(${id},'naver',${v},${json(data)}::text::jsonb) on conflict(article_id,channel) do update set posts=excluded.posts,version=excluded.version,revision=gen_random_uuid(),failure=null`;
}
export async function naverAction(
  t: Tx,
  actor: string,
  id: string,
  v: number,
  op: string,
  get: (key: string) => string,
) {
  const paid = await verified(t, id, v);
  const [n] =
    await t`select * from channel_posts where article_id=${id} and channel='naver' and version=${v} for update`;
  const revision = get("revision");
  check((n?.revision || "") === revision, "최신 원고를 다시 열어 주세요.");
  if (op === "naverPrepare" || op === "naverSave")
    return prepare(
      t,
      id,
      v,
      revision,
      op === "naverSave"
        ? { preview: get("preview"), description: get("description") }
        : undefined,
    );
  const [approved] =
    await t`select 1 from editorial_approvals e join channel_posts p using(article_id,channel,version) where article_id=${id} and channel='naver' and revoked is null and e.snapshot=p.posts`;
  if (op === "naverAI") {
    check(!approved && !n?.posted_at, "승인 상태를 확인하세요.");
    return enqueue(12, 12, { article: id, version: v, revision, paid }, t);
  }
  check(n && n.posts.paid === paid, "공개 정책에 맞춰 다시 변환하세요.");
  if (op === "naverCancel") {
    if (n.external_url) {
      check(
        !(
          await t`select 1 from x_posts where source=${id} and link=${n.external_url} and state='발행 중'`
        ).length,
        "X 발행 중입니다.",
      );
      await t`update x_posts set state='재검토',approval=null,due=null,evidence=null,revision=revision+1,updated=now(),failure='네이버 연결 해제' where source=${id} and link=${n.external_url} and state not in ('발행','확인 필요','반려')`;
    }
    await revoke(t, id, "naver");
    await t`update channel_posts set posted_at=null,external_url=null,planned_at=null,revision=gen_random_uuid(),failure=null where article_id=${id} and channel='naver'`;
    return;
  }
  check(!n.posted_at, "이미 발행을 기록했습니다.");
  if (op === "naverApprove") {
    check(
      !approved && (!paid || n.posts.preview),
      "미리보기와 승인 상태를 확인하세요.",
    );
    await t`insert into editorial_approvals(article_id,version,channel,actor,snapshot) values(${id},${v},'naver',${actor},${json(n.posts)}::text::jsonb)`;
    return;
  }
  check(approved, "네이버 원고 승인이 필요합니다.");
  const date = (key: string) => new Date(get(key) + ":00+09:00");
  if (op === "naverRecord") {
    const url = naverUrl(get("url"));
    const posted = date("posted");
    check(
      get("confirmed") && posted.getTime() <= Date.now(),
      "실제 발행 여부와 일시를 확인하세요.",
    );
    await t`update channel_posts set external_url=${url},posted_at=${posted},failure=null where article_id=${id} and channel='naver'`;
  } else if (op === "naverPlan") {
    if(get("planned"))await channelQuota(t,"naver",date("planned"),id);
    await t`update channel_posts set planned_at=${get("planned") ? date("planned") : null},failure=${get("failure") || null} where article_id=${id} and channel='naver'`;
  } else throw Error("작업을 확인하세요.");
}
