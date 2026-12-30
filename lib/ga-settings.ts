// A stream ID alone is not approval to transfer visitor information.
export function gaSettings() {
  const id = process.env.GA4_MEASUREMENT_ID || "";
  const transfer = process.env.GA4_TRANSFER_NOTICE?.trim();
  const reason = !/^G-[A-Z0-9]{6,16}$/.test(id)
    ? "웹 스트림 측정 ID 미설정"
    : !transfer
      ? "이전 대상·국가·보유기간과 연락처 확인 필요"
      : process.env.GA4_PRIVACY_APPROVED !== "yes"
        ? "민감정보 및 이전 동의 요건 검토 필요"
        : "";
  return { id, reason, transfer };
}
