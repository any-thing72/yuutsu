import { sql } from "./db";
import { check } from "./editor";
import { billingMode } from "./members";
import { protect, reveal, vaultReady } from "./vault";
type Order = Record<string, any>;
const env = process.env;
const testCid = (bill: boolean) => (bill ? "TCSUBSCRIP" : "TC0ONETIME");
export function cid(bill: boolean) {
  return billingMode() === "test"
    ? testCid(bill)
    : bill
      ? env.KAKAOPAY_SUBSCRIPTION_CID
      : env.KAKAOPAY_CID;
}
function secret() {
  return billingMode() === "test"
    ? env.KAKAOPAY_TEST_SECRET
    : env.KAKAOPAY_LIVE_SECRET;
}
export function kakaoEnabled(bill: boolean) {
  const mode = billingMode();
  const id = cid(bill);
  return !!(
    secret() &&
    id &&
    env.SITE_URL &&
    (!bill || vaultReady()) &&
    (mode === "test" ||
      (mode === "live" &&
        env.LIVE_CONTRACT === "confirmed" &&
        !id.startsWith("TC") &&
        env.SITE_URL.startsWith("https://")))
  );
}
async function api(path: string, o: Order, params: Order) {
  check(
    o.mode === billingMode() &&
      o.provider === "kakaopay" &&
      kakaoEnabled(o.recurring) &&
      o.kakao_cid === cid(o.recurring),
    "카카오페이 환경 및 가맹점 확인 필요",
  );
  const res = await fetch(
    "https://open-api.kakaopay.com/online/v1/payment/" + path,
    {
      method: "POST",
      headers: {
        Authorization: "SECRET_KEY " + secret(),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ ...params, cid: o.kakao_cid }),
      signal: AbortSignal.timeout(15000),
      redirect: "error",
      cache: "no-store",
    },
  );
  if (!res.ok) throw Error("카카오페이 " + path + " HTTP " + res.status);
  return (await res.json()) as Order;
}
function item(o: Order) {
  return {
    partner_order_id: o.id,
    partner_user_id: o.user_id,
    item_name: o.name,
    quantity: 1,
    total_amount: o.amount,
    tax_free_amount: 0,
  };
}
export async function ready(o: Order) {
  const state = crypto.randomUUID();
  const base =
    env.SITE_URL + "/checkout/return?order=" + o.id + "&state=" + state;
  const r = await api("ready", o, {
    ...item(o),
    approval_url: base,
    cancel_url: base + "&result=cancel",
    fail_url: base + "&result=fail",
  });
  function safe(v: string) {
    const u = new URL(v);
    check(
      u.protocol === "https:" &&
        /(^|\.)(kakao\.com|kakaopay\.com)$/.test(u.hostname),
      "카카오페이 이동 주소 확인 필요",
    );
    return u.href;
  }
  check(typeof r.tid === "string" && r.tid, "결제 준비 실패");
  const urls = {
    desktop: safe(r.next_redirect_pc_url),
    mobile: safe(r.next_redirect_mobile_url),
  };
  const [saved] =
    await sql`update orders set kakao_tid=${r.tid},kakao_state=${state} where id=${o.id} and status='대기' and provider='kakaopay' returning id`;
  check(saved, "이미 처리 중인 주문입니다.");
  return urls;
}
export async function cancelReady(uid: string, id: string, state: string) {
  await sql`update orders set status='실패',error='결제 중단',kakao_state=null where id=${id} and user_id=${uid} and provider='kakaopay' and mode=${billingMode()} and kakao_state=${state} and status='대기'`;
}
export async function kakaoPayment(
  o: Order,
  token?: string,
  state?: string,
  renew = false,
) {
  if (o.status === "대기" && token) {
    const [locked] =
      await sql`update orders set status='처리 중',kakao_state=null where id=${o.id} and status='대기' and provider='kakaopay' and ((${renew} and cycle is not null) or (cycle is null and kakao_state=${state || null} and kakao_tid=${o.kakao_tid})) and exists(select from products p,site_options s where p.id=orders.product and p.active and s.sales) returning id`;
    check(locked, "결제 요청의 유효기간 또는 처리 상태를 확인하세요.");
    const r = renew
      ? await api("subscription", o, { ...item(o), sid: token })
      : await api("approve", o, {
          tid: o.kakao_tid,
          partner_order_id: o.id,
          partner_user_id: o.user_id,
          pg_token: token,
        });
    check(
      r.tid &&
        (!renew ? r.tid === o.kakao_tid : true) &&
        r.cid === o.kakao_cid &&
        r.partner_order_id === o.id &&
        r.partner_user_id === o.user_id &&
        r.amount?.total === o.amount,
      "승인 정보 불일치",
    );
    const sid = renew ? token : r.sid;
    check(!o.recurring || sid, "정기결제 SID 확인 필요");
    await sql`update orders set kakao_tid=${r.tid},billing_key=${o.recurring ? protect(sid, o.user_id) : null} where id=${o.id}`;
    o.kakao_tid = r.tid;
  }
  return inquiry(o);
}
export async function inquiry(o: Order) {
  check(o.kakao_tid, "카카오페이 TID 확인 필요");
  const r = await api("order", o, { tid: o.kakao_tid });
  check(
    r.tid === o.kakao_tid &&
      r.cid === o.kakao_cid &&
      r.partner_order_id === o.id &&
      r.partner_user_id === o.user_id &&
      r.item_name === o.name &&
      r.amount?.total === o.amount,
    "카카오페이 주문 대조 실패",
  );
  const status =
    r.status === "SUCCESS_PAYMENT"
      ? "PAID"
      : r.status === "CANCEL_PAYMENT"
        ? "CANCELLED"
        : null;
  check(status, "카카오페이 거래 확인 필요");
  const [saved] = await sql`select billing_key from orders where id=${o.id}`;
  const sid = saved.billing_key ? reveal(saved.billing_key, o.user_id) : r.sid;
  if (o.recurring && status === "PAID" && o.status !== "결제 완료")
    check(sid && (!r.sid || sid === r.sid), "SID 대조 실패");
  return {
    id: o.id,
    transactionId: r.tid,
    status,
    storeId: r.cid,
    currency: "KRW",
    orderName: r.item_name,
    amount: r.amount,
    channel: { type: o.mode.toUpperCase(), key: r.cid },
    customer: { id: r.partner_user_id },
    billingKey: sid,
  };
}
export async function kakaoCancel(o: Order) {
  const result = await api("cancel", o, {
    tid: o.kakao_tid,
    cancel_amount: o.amount,
    cancel_tax_free_amount: 0,
  });
  check(result.tid === o.kakao_tid, "취소 거래 확인 필요");
  const r = await inquiry(o);
  check(r.status === "CANCELLED", "전액 취소 확인 필요");
  return r;
}
export async function stopKakao(o: Order, key: string) {
  const sid = reveal(key, o.user_id);
  const result = await api("manage/subscription/inactive", o, { sid });
  check(
    result.sid === sid && result.status === "INACTIVE",
    "정기결제 해지 확인 필요",
  );
}
