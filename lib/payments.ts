import {
  cid,
  kakaoEnabled,
  ready,
  kakaoPayment,
  kakaoCancel,
  stopKakao,
} from "./kakao";
import { protect, reveal, vaultReady } from "./vault";
import { PaymentClient, Webhook } from "@portone/server-sdk";
import { sql, Tx } from "./db";
import { check } from "./editor";
import { billingMode } from "./members";
import { z } from "zod";
const client = () =>
  PaymentClient({
    secret: process.env.PORTONE_SECRET!,
    storeId: process.env.PORTONE_STORE,
  });
const channel = (bill: boolean) =>
  bill ? process.env.PORTONE_BILLING_CHANNEL : process.env.PORTONE_CHANNEL;
export function provider(): string {
  if (billingMode() === "mock") return "mock";
  return process.env.PAYMENT_PROVIDER || "kakaopay";
}
export function configured(bill: boolean, pg = provider()) {
  if (pg === "kakaopay") return kakaoEnabled(bill);
  if (pg !== "portone" && pg !== "mock") return false;
  const mode = billingMode();
  return (
    mode === "mock" ||
    (mode !== "off" &&
      (!bill || vaultReady()) &&
      !!(
        process.env.PORTONE_SECRET &&
        process.env.PORTONE_STORE &&
        channel(bill) &&
        process.env.PORTONE_WEBHOOK_SECRET &&
        process.env.SITE_URL
      ) &&
      (mode !== "live" || process.env.LIVE_CONTRACT === "confirmed"))
  );
}
export async function offers(uid: string | null = null) {
  const rows =
    await sql`select p.*,v.amount,v.id price,array(select article from product_contents where product=p.id) articles from products p cross join lateral(select * from prices where product=p.id order by created desc limit 1)v,site_options s where s.sales and active and not exists(select from subscriptions sub where p.kind='구독' and sub.user_id=${uid} and sub.mode=${billingMode()} and sub.expires>now() and sub.status in ('구독 중','해지 예정')) and not exists(select from orders o where p.kind<>'구독' and o.product=p.id and o.user_id=${uid} and o.mode=${billingMode()} and o.status='결제 완료') and not exists(select from product_contents pc left join published w on w.id=pc.article where pc.product=p.id and w.id is null) order by kind='구독' desc`;
  return rows.filter((r) => configured(r.kind === "구독"));
}
async function order(
  t: Tx,
  uid: string,
  price: string,
  cycle?: Date,
  pg = provider(),
) {
  const mode = billingMode();
  await t`select id from profiles where id=${uid} for update`;
  const [p] =
    await t`select p.*,v.amount,array(select article from product_contents where product=p.id) articles from products p join prices v on v.product=p.id,site_options s where v.id=${price} and p.active and s.sales and (${!!cycle} or v.id=(select id from prices where product=p.id order by created desc limit 1)) for update of p`;
  check(p, "판매 상태와 가격을 다시 확인하세요.");
  const bill = p.kind === "구독";
  check(configured(bill, pg), "결제 설정이 필요합니다.");
  if (bill) {
    const [s] =
      await t`select * from subscriptions where user_id=${uid} and mode=${mode} for update`;
    check(
      cycle
        ? s?.status === "구독 중" && +s.expires === +cycle
        : !s || s.expires <= new Date() || s.status === "환불",
      "구독 상태를 확인하세요.",
    );
  } else {
    check(
      p.articles.length &&
        !(
          await t`select 1 from product_contents pc left join published w on w.id=pc.article where pc.product=${p.id} and w.id is null`
        ).length,
      "미발행 콘텐츠입니다.",
    );
    check(
      !(
        await t`select from orders where user_id=${uid} and product=${p.id} and mode=${mode} and status='결제 완료'`
      ).length,
      "이미 구매한 상품입니다.",
    );
  }
  const [pending] =
    await t`select * from orders where user_id=${uid} and product=${p.id} and mode=${mode} and status in ('대기','처리 중')`;
  if (pending) {
    check(
      !cycle &&
        pending.provider === pg &&
        pending.status === "대기" &&
        pending.price === price,
      "처리 중인 주문이 있습니다.",
    );
    return pending;
  }
  const [o] =
    await t`insert into orders(user_id,product,price,name,amount,mode,articles,recurring,cycle,provider,kakao_cid) values(${uid},${p.id},${price},${p.name},${p.amount},${mode},${p.articles},${bill},${cycle || null},${pg},${pg === "kakaopay" ? cid(bill)! : null}) returning *`;
  return o;
}
export async function beginOrder(uid: string, price: string) {
  const o = await sql.begin((t) => order(t, uid, price));
  return {
    id: o.id,
    kakao: o.provider === "kakaopay" ? await ready(o) : null,
    customerId: uid,
    amount: o.amount,
    name: o.name,
    bill: o.recurring,
    mode: o.mode,
    storeId: process.env.PORTONE_STORE || "",
    channelKey: channel(o.recurring) || "",
    redirectUrl: process.env.SITE_URL + "/checkout/return?order=" + o.id,
  };
}
const receipt = z.object({
  id: z.string(),
  transactionId: z.string().min(1),
  status: z.enum(["PAID", "CANCELLED", "FAILED"]),
  storeId: z.string(),
  currency: z.literal("KRW"),
  orderName: z.string(),
  amount: z.object({ total: z.number() }),
  channel: z.object({ type: z.string(), key: z.string() }),
  customer: z.object({ id: z.string() }),
  billingKey: z.string().optional(),
});
export async function settle(
  event: string,
  payload: unknown,
  reason = "PG 취소",
  pg = billingMode() === "mock" ? "mock" : "portone",
) {
  const r = receipt.parse(payload);
  return sql.begin(async (t) => {
    const [o] =
      await t`select * from orders where id=${r.id} and mode=${billingMode()} for update`;
    check(
      o &&
        o.provider === pg &&
        o.amount === r.amount.total &&
        o.name === r.orderName &&
        o.user_id === r.customer.id,
      "주문 대조 실패",
    );
    if (pg === "kakaopay")
      check(
        o.kakao_tid === r.transactionId && o.kakao_cid === r.storeId,
        "카카오페이 거래 불일치",
      );
    else if (o.mode !== "mock")
      check(
        r.storeId === process.env.PORTONE_STORE &&
          r.channel.type === o.mode.toUpperCase() &&
          r.channel.key === channel(o.recurring),
        "결제 채널 불일치",
      );
    const added =
      await t`insert into payment_events(id,order_id,status) values(${event},${o.id},${r.status}) on conflict do nothing returning id`;
    if (!added.length || o.status === "환불") return;
    if (r.status === "CANCELLED") {
      if (o.status === "결제 완료") {
        await t`insert into refunds(order_id,amount,reason) values(${o.id},${o.amount},${reason}) on conflict do nothing`;
        await t`update entitlements set revoked=now() where order_id=${o.id}`;
        await t`update subscriptions set status='환불',billing_key=null where latest=${o.id}`;
      }
      await t`update orders set status='환불',billing_key=null where id=${o.id}`;
      return;
    }
    if (o.status === "결제 완료") return;
    if (r.status === "FAILED") {
      await t`update orders set status='실패',error='결제 거절',billing_key=null where id=${o.id}`;
      if (o.cycle)
        await t`update subscriptions set status='갱신 실패',billing_key=null where user_id=${o.user_id} and mode=${o.mode} and expires=${o.cycle}`;
      return;
    }
    check(
      !o.recurring ||
        (o.billing_key && reveal(o.billing_key, o.user_id) === r.billingKey),
      "빌링키 불일치",
    );
    await t`insert into payments(order_id,transaction_id,amount) values(${o.id},${r.transactionId},${o.amount})`;
    await t`update orders set status='결제 완료',billing_key=null,error=null where id=${o.id}`;
    if (o.recurring)
      await t`insert into subscriptions values(${o.user_id},${o.mode},${o.billing_key},${o.price},'구독 중',date_trunc('milliseconds',now()+interval '1 month'),${o.id}) on conflict(user_id,mode) do update set expires=excluded.expires,status=excluded.status,billing_key=excluded.billing_key,price=excluded.price,latest=excluded.latest`;
    else
      await t`insert into entitlements(order_id,user_id,article) select id,user_id,unnest(articles) from orders where id=${o.id}`;
  });
}
export function mockReceipt(o: Record<string, any>, status = "PAID") {
  check(billingMode() === "mock", "로컬 전용");
  return {
    id: o.id,
    transactionId: "test-" + o.id,
    status,
    storeId: "local",
    currency: "KRW",
    orderName: o.name,
    amount: { total: o.amount },
    channel: { type: "TEST", key: "local" },
    customer: { id: o.user_id },
    billingKey: o.recurring ? "local" : undefined,
  };
}
async function sync(
  id: string,
  event = crypto.randomUUID() as string,
  reason?: string,
) {
  const r = await client().getPayment({ paymentId: id });
  await settle(event, r, reason);
}
export async function complete(
  uid: string,
  id: string,
  key?: string,
  renew = false,
  state?: string,
) {
  const [o] =
    await sql`select * from orders where user_id=${uid} and id=${id} and mode=${billingMode()}`;
  check(o, "주문 없음");
  if (o.status === "결제 완료") return;
  if (o.provider === "kakaopay") {
    try {
      const r = await kakaoPayment(o, key, state, renew);
      await settle(
        "kakaopay:" + r.transactionId + ":" + r.status,
        r,
        undefined,
        "kakaopay",
      );
    } catch (e) {
      await sql`update orders set error='카카오페이 거래 확인 필요' where id=${id} and status='처리 중'`;
      throw e;
    }
    return;
  }
  if (o.recurring && o.status === "대기") {
    check(key && configured(true, o.provider), "빌링키 확인 필요");
    if (o.mode !== "mock" && !renew) {
      const k = await client().billingKey.getBillingKeyInfo({
        billingKey: key!,
      });
      check(
        k.status === "ISSUED" &&
          "customer" in k &&
          k.customer.id === uid &&
          k.issueId === id &&
          k.storeId === process.env.PORTONE_STORE &&
          k.channels.some(
            (ch) =>
              ch.type === o.mode.toUpperCase() && ch.key === channel(true),
          ),
        "빌링키 소유자 또는 채널 불일치",
      );
    }
    const locked =
      await sql`update orders set status='처리 중',billing_key=${protect(key!, uid)} where id=${id} and status='대기' and exists(select from products p,site_options s where p.id=orders.product and p.active and s.sales) returning id`;
    check(locked.length, "이미 처리 중이거나 판매 중지된 주문입니다.");
    if (o.mode !== "mock") {
      try {
        await client().payWithBillingKey({
          paymentId: id,
          billingKey: key!,
          channelKey: channel(true),
          orderName: o.name,
          amount: { total: o.amount },
          currency: "KRW",
          customer: { id: uid },
        });
      } catch {
        await sql`update orders set error='PG 응답 확인 필요' where id=${id}`;
      }
    }
  }
  if (o.mode === "mock") await settle("mock-" + id, mockReceipt(o));
  else await sync(id);
}
export async function renewDue() {
  const mode = billingMode();
  await sql`update subscriptions set status='만료',billing_key=null where expires<=now() and status='해지 예정' and mode=${mode}`;

  const rows =
    await sql`select s.*,(select provider from orders where id=s.latest) provider from subscriptions s where expires<=now() and exists(select from products p,site_options s where p.kind='구독' and p.active and s.sales) and status='구독 중' and mode=${mode} and billing_key is not null`;
  for (const s of rows) {
    if (!configured(true, s.provider)) continue;
    try {
      const o = await sql.begin((t) =>
        order(t, s.user_id, s.price, s.expires, s.provider),
      );
      await complete(s.user_id, o.id, reveal(s.billing_key, s.user_id), true);
    } catch {
      await sql`update subscriptions set status='갱신 실패' where user_id=${s.user_id} and mode=${mode} and expires=${s.expires} and status='구독 중'`;
    }
  }
}
export async function refund(id: string, reason: string) {
  const [o] =
    await sql`select * from orders where id=${id} and mode=${billingMode()} and status='결제 완료'`;
  check(o && reason.trim(), "환불 대상과 사유를 확인하세요.");
  if (o.mode === "mock")
    return settle("refund-" + id, mockReceipt(o, "CANCELLED"), reason);
  if (o.provider === "kakaopay") {
    const r = await kakaoCancel(o);
    await settle(
      "kakaopay:" + o.kakao_tid + ":CANCELLED",
      r,
      reason,
      "kakaopay",
    );
    return;
  }
  check(configured(o.recurring, o.provider), "결제 설정을 확인하세요.");
  await client().cancelPayment({ paymentId: id, reason, amount: o.amount });
  await sync(id, crypto.randomUUID(), reason);
}
export async function webhook(body: string, headers: Headers) {
  const secret = process.env.PORTONE_WEBHOOK_SECRET;
  check(secret && ["test", "live"].includes(billingMode()), "결제 설정 필요");
  await Webhook.verify(secret!, body, Object.fromEntries(headers));
  const data = JSON.parse(body).data;
  check(data?.storeId === process.env.PORTONE_STORE, "상점 불일치");
  if (data.paymentId) await sync(data.paymentId, headers.get("webhook-id")!);
}

export async function cancelMembership(uid: string) {
  const [s] =
    await sql`update subscriptions set status='해지 예정' where user_id=${uid} and mode=${billingMode()} and status='구독 중' and expires>now() returning *`;
  if (!s) return;
  const [o] = await sql`select * from orders where id=${s.latest}`;
  if (o.provider === "kakaopay" && s.billing_key) {
    try {
      await stopKakao(o, s.billing_key);
    } catch {
      await sql`update orders set error='자동 갱신 중지됨 · 카카오페이 SID 해지 확인 필요' where id=${o.id}`;
      return;
    }
  }
  await sql`update subscriptions set billing_key=null where latest=${s.latest} and status='해지 예정'`;
}

export async function reconcileKakao(id: string) {
  const [o] =
    await sql`select * from orders where id=${id} and mode=${billingMode()} and provider='kakaopay'`;
  check(o, "카카오페이 주문이 없습니다.");
  const r = await kakaoPayment(o);
  await settle(
    "kakaopay:" + r.transactionId + ":" + r.status,
    r,
    "카카오페이 취소 확인",
    "kakaopay",
  );
}
