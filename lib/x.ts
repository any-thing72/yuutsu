import {channelQuota} from "./daily-edition";
import { sql, json, Tx } from "./db";
import { check, enqueue } from "./editor";
import { types, review, similar, needsFact, uniqueX, voiceExamples } from "./x-policy";
import { z } from "zod";
import twitter from "twitter-text";
type Row = Record<string, any>;
export const finalText = (p: Row) => p.body + (p.link ? "\n\n" + p.link : "");
// All source pickers and send-time checks use the same published revision.
export const xSourceEligible = sql`a.status='발행' and (
 (select result->>'pass' from fact_checks where article_id=p.id and version=a.version order by created desc limit 1)='true'
 or exists(select from editorial_approvals e where e.article_id=p.id and e.version=a.version
 and e.channel='web' and e.revoked is null and e.snapshot->>'reviewMode'='manual'))`;
export async function sourceInfo(t: Tx, id?: string | null) {
  if (!id) return null;
  const [r] =
    await t`select a.id,a.version,p.data,n.external_url from published p join articles a using(id) left join confirmed_naver n on n.article_id=p.id where p.id=${id} and not p.paid and p.published_at<=now() and ${xSourceEligible} for share of p`;
  check(r, "검증을 통과한 무료 발행 기사를 선택하세요.");
  return r;
}
export function articleLink(s: Row | null, mode: string) {
  if (!mode || mode === "none") return null;
  check(s, "연결할 기사가 없습니다.");
  if (mode === "naver") {
    check(s?.external_url, "네이버 발행 확인이 필요합니다.");
    return s!.external_url as string;
  }
  check(mode === "web" && process.env.SITE_URL, "사이트 주소 설정 필요");
  return process.env.SITE_URL + "/article/" + s!.id;
}
export async function currentX(t: Tx, p: Row) {
  const s = await sourceInfo(t, p.source);
  if (s)
    check(
      s.version === p.version &&
        (!p.link ||
          p.link === s.external_url ||
          p.link === articleLink(s, "web")),
      "연결된 원본이나 주소가 변경되었습니다.",
    );
  review(p.body, !!p.candidate);
  check(
    twitter.parseTweet(finalText(p)).valid,
    "링크 포함 X 길이를 확인하세요.",
  );
  check(
    !p.needs_check || p.evidence?.pass === true,
    "현재 문구의 팩트체크 통과가 필요합니다.",
  );
}
export async function xPlan(t: Tx | typeof sql) {
  const [s] = await t`select * from x_settings`;
  const counts =
    await t`select kind,count(*) n from x_posts where state in ('발행','예약','승인','발행 중') group by kind`;
  const total = counts.reduce((sum, r) => sum + Number(r.n), 0);
  const scores = [s.empathy, s.question, s.knowledge].map((weight, i) =>
    weight
      ? ((total + 1) * weight) / 100 -
        Number(counts.find((c) => c.kind === types[i])?.n || 0)
      : -Infinity,
  );
  return { ...s, next: types[scores.indexOf(Math.max(...scores))] };
}
export async function brief(
  t: Tx,
  kind: string,
  subject: string,
  source?: string,
) {
  z.enum(types).parse(kind);
  const s = await sourceInfo(t, source);
  check(kind !== types[2] || s, "전문지식형은 검증한 기사가 필요합니다.");
  await enqueue(
    13,
    13,
    {
      kind,
      subject: subject.slice(0, 250),
      source: s?.id,
      version: s?.version,
      topic: "x:" + crypto.randomUUID(),
    },
    t,
  );
}
export async function autoBrief() {
  await sql.begin(async (t) => {
    const [due] =
      await t`update x_settings set last_run=now() where automatic and (last_run is null or last_run<=now()-hours*interval '1 hour') returning *`;
    if (!due) return;
    const { next } = await xPlan(t);
    const [r] =
      await t`select p.id from published p join articles a using(id) where not paid and p.published_at<=now() and ${xSourceEligible} order by (select count(*) from x_posts where source=p.id),published_at desc limit 1`;
    if (next === types[2] && !r) {
      await t`insert into pipeline_jobs(stage,until_stage,context,status,error) values(13,13,'{}','실패','검증된 무료 기사 없음')`;
      return;
    }
    await brief(t, next, "", next === types[2] ? r.id : undefined);
  });
}
export async function logX(t: Tx, id: string, actor: string, op: string) {
  await t`insert into x_events select id,${actor},${op},to_jsonb(p),now() from x_posts p where id=${id}`;
}
export async function editX(actor: string, f: FormData) {
  const get = (k: string) => String(f.get(k) || "").trim(),
    op = get("op"),
    id = get("id") || crypto.randomUUID();
  return sql.begin(async (t) => {
    if (op === "config") {
      const nums = ["empathy", "question", "knowledge", "hours"].map((k) =>
        Number(get(k)),
      );
      check(
        nums.every(Number.isInteger) &&
          Math.min(...nums) >= 0 &&
          nums[0] + nums[1] + nums[2] === 100 &&
          nums[3] >= 1 &&
          nums[3] <= 720,
        "비율 합계는 100, 간격은 1~720시간입니다.",
      );
      await t`update x_settings set empathy=${nums[0]},question=${nums[1]},knowledge=${nums[2]},hours=${nums[3]},automatic=${f.has("automatic")}`;
      return "";
    }
    if (op === "brief") {
      await brief(t, get("kind"), get("subject"), get("source"));
      return "";
    }
    const [p] = await t`select * from x_posts where id=${id} for update`;
    if (p)
      check(p.revision === Number(get("revision")), "최신 원고를 다시 여세요.");
    else check(op === "save" && !get("id"), "원고가 없습니다.");
    if (op === "save") {
      check(
        !p || ["검토 대기", "재검토", "반려"].includes(p.state),
        "먼저 승인을 취소하세요.",
      );
      const kind = z.enum(types).parse(get("kind")),
        body = get("body"),
        subject = get("subject").slice(0, 250);
      const s = await sourceInfo(t, get("source"));
      const link = articleLink(s, get("link"));
      const candidate = get("candidate") || p?.candidate || null;
      let claim = false;
      if (candidate) {
        const [r] =
          await t`select output from agent_runs where id=${candidate} and stage=13 and status='완료'`;
        const choice = r?.output?.choices?.[Number(get("choice") || 0)];
        check(choice, "후보를 확인하세요.");
        claim = p ? p.needs_check : choice.claim;
      }
      review(body, !!candidate);
      check(
        !twitter.extractUrls(body).length,
        "본문의 URL을 지우고 발행된 기사를 선택하세요.",
      );
      check(
        twitter.parseTweet(finalText({ body, link })).valid,
        "링크 포함 길이 초과",
      );
      check(
        kind !== types[1] || /[?？]$/.test(body),
        "일상에서 출발하는 질문으로 마무리하세요.",
      );
      const needs =
        claim || kind === types[2] || needsFact(body) || f.has("claim");
      check(
        !needs || s,
        "학술·의학 주장이나 수치가 있으면 검증한 무료 기사를 선택하세요.",
      );
      await uniqueX(t, body, id);
      const [saved] =
        await t`insert into x_posts(id,kind,body,subject,source,version,link,candidate,needs_check) values(${id},${kind},${body},${subject},${s?.id || null},${s?.version || null},${link},${candidate},${needs})
on conflict(id) do update set kind=excluded.kind,body=excluded.body,subject=excluded.subject,source=excluded.source,version=excluded.version,link=excluded.link,revision=x_posts.revision+1,needs_check=excluded.needs_check,evidence=null,state='검토 대기',failure=null,approval=null,due=null,updated=now() returning revision`;
      if (needs)
        await enqueue(
          14,
          14,
          {
            post: id,
            revision: saved.revision,
            topic: "x:" + id + ":" + saved.revision,
          },
          t,
        );
    } else if (op === "metrics") {
      check(p.state === "발행", "발행된 게시물만 기록합니다.");
      const values = Object.fromEntries(
        ["likes", "reposts", "views", "clicks"].map((k) => [
          k,
          get(k) === "" ? null : Number(get(k)),
        ]),
      );
      check(
        Object.values(values).every(
          (n) => n === null || (Number.isSafeInteger(n) && n >= 0),
        ),
        "반응 수를 확인하세요.",
      );
      await t`update x_posts set metrics=${json(values)}::text::jsonb where id=${id}`;
    } else if (op === "approve") {
      check(
        p.state === "검토 대기" &&
          f.has("safe") &&
          f.has("original") &&
          f.has("verified"),
        "문체와 안전성, 독창성, 근거를 검토하세요.",
      );
      await currentX(t, p);
      await uniqueX(t, p.body, id);
      await t`update x_posts set state='승인',approval=jsonb_build_object('actor',${actor}::text,'revision',revision,'text',${finalText(p)}::text,'at',now()),updated=now() where id=${id}`;
    } else if (op === "cancel" || op === "reject") {
      check(
        ["검토 대기", "승인", "예약", "실패", "재검토"].includes(p.state),
        "현재 상태에서 취소할 수 없습니다.",
      );
      await t`update x_posts set state=${op === "reject" ? "반려" : "검토 대기"},approval=null,due=null,revision=revision+1,updated=now() where id=${id}`;
    } else if (op === "notPosted") {
      check(p.state === "확인 필요" && f.has("confirmed"), "미발행 확인 필요");
      await t`update x_posts set state='검토 대기',approval=null,due=null,revision=revision+1,updated=now() where id=${id}`;
    } else {
      check(
        (["승인", "실패"].includes(p.state) ||
          (op === "record" && p.state === "확인 필요")) &&
          p.approval?.text === finalText(p) &&
          p.approval?.revision === p.revision,
        "현재 문구의 승인이 필요합니다.",
      );
      if (op === "record") {
        if (p.state !== "확인 필요") await currentX(t, p);
        const when = new Date(get("posted") + ":00+09:00");
        check(
          f.has("confirmed") &&
            when.getTime() <= Date.now() &&
            /^https:\/\/x\.com\/\w+\/status\/\d+$/.test(get("url")),
          "실제 게시물 URL과 발행 시각을 확인하세요.",
        );
        await t`update x_posts set state='발행',posted=${when},url=${get("url")},failure=null,updated=now() where id=${id}`;
      } else {
        check(op === "schedule", "지원하지 않는 작업입니다.");
        await currentX(t, p);
        const when = new Date(get("due") + ":00+09:00");
        check(Number.isFinite(when.getTime()), "발행 시각을 지정하세요.");
        await channelQuota(t,"x",when,id);
        await t`update x_posts set state='예약',due=${when},failure=null,updated=now() where id=${id}`;
      }
    }
    await logX(t, id, actor, op);
    return id;
  });
}
export async function recentX() {
  return sql`select kind,subject,body from x_posts where state not in ('반려','재검토') order by updated desc limit 80`;
}
export const empathyStyle = `공감형은 한국어 트위터에 쓸 짧은 혼잣말이다. 독자가 '아 이거 나도 그러는데' 싶도록 사소한 속사정을 정확히 짚는다. 카메라로 타인을 관찰하는 소설이나 대사극은 쓰지 않는다. 표정과 몸짓, 손가락, 눈빛, 침묵, 웃음, 머뭇거리는 모습과 배경 묘사는 전부 뺀다. 인용 대화로 시작하지 않는다. 주어 없이 자연스럽게, 한국에서 실제로 쓰는 어순으로. 운영자 과거 경험으로 쓰지 않는다.
문체 참고용 예시 (소재, 표현 재사용 금지)
- ${voiceExamples.join("\n-")}
각 메모에서 뜻밖인데 납득이 되는 부분을 살린다. 혼자 중얼거려 보고 어색하면 다시 쓴다. ~네, ~더라, ~했어 같은 꾸민 말투 금지. 세 문장 다 음슴체로 쓰지 않는다. 한 후보당 30~90자. 교훈과 해설, 의학적 주장, 홍보 없이 끝낸다. reason에는 무슨 마음인지 한 줄만. 이미 다룬 소재를 피한다.`;
const scenes = [
  "오랜만에 연락하고 싶지만 그동안 어떻게 지냈는지 요약할 엄두가 안 남",
  "좋아하는 드라마 마지막 회를 남겨두면 아직 볼 게 있음",
  "쉬려고 일정을 비웠는데 주말에 뭐 했냐고 물으면 대답할 게 없어서 아까워짐",
  "단톡방에서 다들 되는 날짜가 정해지길 바라면서 정작 달력은 안 봄",
  "뭔가 해 볼까 싶어서 입문 장비 알아보는 동안이 제일 재밌었음",
  "거절할 생각이었는데 아예 안 불렀다는 걸 알면 서운함",
  "바로 답장하면 대화가 이어질까 봐 미룸. 그 사람이 싫은 건 아님",
  "할 일이 딱 하나 남아 있으면 안 하면서도 종일 그 일 하는 기분",
  "옛 친구와 큰 얘기보다 별것 아닌 걸 실시간으로 알려주던 사이가 그리움",
  "퇴근길엔 하고 싶은 게 여럿이었는데 집에 오니 다 할 일로 느껴짐",
  "힘들다고 말해놓고 상대가 걱정하면 안심시키는 데 더 오래 걸림",
  "부담 없이 만나던 친구와 약속 한번 잡는 데 몇 주가 걸리니 근황만 나누다 끝남",
  "취미를 다시 해보고 싶은 건지 그게 재밌던 때로 돌아가고 싶은 건지 헷갈림",
  "안부를 묻고 싶은데 지난번 대화도 먼저 시작한 게 신경 쓰임",
  "잠은 오는데 지금 자버리면 오늘 하루에 일밖에 한 게 없어서 아까움",
];
export async function empathyBrief(subject?: string) {
  const [r] = await sql`select count(*) n from agent_runs where stage=13 and input->'input' ? '장면' and input->'context'->>'kind'='공감형'`;
  const batch = Number(r.n);
  if (!subject?.trim() && batch * 3 >= scenes.length) {
    const recent = await sql`select input->'input'->'장면' as scene from agent_runs
      where stage=13 and input->'input' ? '장면' order by created desc limit 10`;
    return { 장면: "최근 장면과 겹치지 않게 한국 일상에서 작지만 구체적인 모순 세 가지를 새로 찾는다.", 최근장면: recent.map(row => row.scene) };
  }
  return {
    장면: subject?.trim() ? "지정 소재를 서로 다른 세 상황으로" :
      scenes.slice(batch * 3, batch * 3 + 3),
  };
}
export async function previousCandidates() {
  const rows = await sql`select output->'choices' choices from agent_runs
    where stage=13 and status='완료' order by created desc limit 30`;
  return rows.flatMap(r => r.choices?.map((c: Row) => String(c.text)) ?? []) as string[];
}

export async function candidates(
  raw: unknown,
  source: Row | null,
  kind?: string,
  related: Row[] = [],
  previous: string[] = [],
) {
  const choices = z
    .object({
      choices: z
        .array(
          z.object({
            text: z.string().trim().min(1),
            claim: z.boolean(),
            safe: z.boolean(),
            novel: z.boolean(),
            reason: z.string(),
            source: z.string().optional(),
            link: z.enum(["none", "web", "naver"]),
          }),
        )
        .min(2)
        .max(5),
    })
    .parse(raw).choices;
  const accepted: typeof choices = [];
  for (const c of choices) {
    if (
      !c.safe ||
      previous.some(body => similar(body, c.text)) ||
      (kind === "공감형" && (c.claim || needsFact(c.text) ||
        /미세한 떨림|다 말해|손가락|만지작|스쳐 지나|눈빛|고개를|마음\s*한[켠편]|낯섦|자리한다|스며든다|문득|묘한|공허함|마음의|하는 순간|하는 날이 있다|인 상태[.!]?$/.test(c.text))) ||
      !c.novel ||
      twitter.extractUrls(c.text).length ||
      accepted.some((a) => similar(a.text, c.text))
    )
      continue;
    try {
      review(c.text, true);
      await sql.begin((t) => uniqueX(t, c.text));
    } catch (e) {
      if (e instanceof Error && !("code" in e)) continue;
      throw e;
    }
    if (kind === types[1] && !/[?？]$/.test(c.text)) continue;
    if (!source && (c.claim || needsFact(c.text))) continue;
    const match = related.find((r) => r.id === c.source);
    c.source = source?.id || match?.id;
    if (
      !c.source ||
      (c.link === "naver" && !source?.external_url && !match?.naver)
    )
      c.link = "none";
    accepted.push(c);
  }
  if (kind === "공감형") check(accepted.length >= 2, "공감형 후보 부족 · 새 장면과 일상어로 다시 작성");
  check(accepted.length, "안전성·중복·길이 기준을 통과한 후보가 없습니다.");
  return { choices: accepted };
}
