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

import { useState, type ReactNode } from "react";

export function DeskMenu({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <nav className="desk-menu newsroom" aria-label="편집국">
      <button type="button" aria-controls="desk-links" aria-expanded={open}
        onClick={() => setOpen(!open)}>{open ? "메뉴 닫기" : "편집국 메뉴"}</button>
      <div id="desk-links" onClick={e => {
        if ((e.target as Element).closest("a")) setOpen(false);
      }}>{children}</div>
    </nav>
  );
}
