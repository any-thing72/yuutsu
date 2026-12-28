"use client";

import Link, { useLinkStatus } from "next/link";

function Label({ text }: { text: string }) {
  const { pending } = useLinkStatus();
  return (
    <span aria-busy={pending}>
      {text}
      {pending && (
        <span className="desk-pending" role="status">
          불러오는 중…
        </span>
      )}
    </span>
  );
}

export function DeskLink({
  href,
  active = false,
  children,
}: {
  href: string;
  active?: boolean;
  children: string;
}) {
  return (
    <Link
      prefetch={false}
      href={href}
      aria-current={active ? "page" : undefined}
      className={active ? "current" : undefined}
    >
      <Label text={children} />
    </Link>
  );
}
