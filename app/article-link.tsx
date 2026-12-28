"use client";
import Link, { useLinkStatus } from "next/link";
import { useState, type ReactNode } from "react";

function Loading() {
  const { pending } = useLinkStatus();
  return pending ? (
    <span role="status" className="desk-pending">
      기사 여는 중…
    </span>
  ) : null;
}

export function ArticleLink({
  id,
  paid,
  featured = false,
  className,
  children,
}: {
  id: string;
  paid?: boolean;
  featured?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const [intent, setIntent] = useState(false);
  return (
    <Link
      href={"/article/" + id}
      className={className}
      prefetch={!paid && (featured || intent)}
      onFocus={() => setIntent(true)}
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse") setIntent(true);
      }}
      onTouchStart={() => setIntent(true)}
    >
      {children}
      <Loading />
    </Link>
  );
}
