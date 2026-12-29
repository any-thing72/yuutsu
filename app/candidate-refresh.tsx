"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";

export function CandidateRefresh({ running, checking = false }: { running: boolean; checking?: boolean }) {
  const router = useRouter();
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    const timer = window.setInterval(refresh, running ? 10000 : 45000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [running, router]);
  return (
    <small role="status">
      {checking ? "팩트체크를 통과하면 승인할 수 있어요." : running
        ? "후보를 생성하고 있어요."
        : "다음 작업 실행을 기다리고 있어요."}{" "}
      완료되면 자동으로 표시됩니다.
    </small>
  );
}
