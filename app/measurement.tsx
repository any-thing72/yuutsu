"use client";
import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { googleAllowed } from "../lib/visitor";

export function Measurement() {
  const path = usePathname();
  const frame = useRef<HTMLIFrameElement | null>(null);
  useEffect(() => {
    const remove = () => {
      frame.current?.remove();
      frame.current = null;
    };
    const check = () => {
      if (!googleAllowed(document.cookie)) remove();
    };
    const sync = (event: StorageEvent) => {
      if (event.key === "google-stop") remove();
    };
    if (!googleAllowed(document.cookie)) {
      try {
        localStorage.setItem("google-stop", "off");
        localStorage.removeItem("google-stop");
      } catch {}
    }
    window.addEventListener("storage", sync);
    window.cookieStore?.addEventListener("change", check);
    window.addEventListener("pageshow", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      remove();
      window.removeEventListener("storage", sync);
      window.cookieStore?.removeEventListener("change", check);
      window.removeEventListener("pageshow", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);
  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      if (!["/", "/about"].includes(path) || !googleAllowed(document.cookie)) {
        frame.current?.remove();
        frame.current = null;
        return;
      }
      if (frame.current) frame.current.remove();
      const el = document.createElement("iframe");
      el.hidden = true;
      el.title = "선택적 Google 방문 분석";
      el.referrerPolicy = "no-referrer";
      el.src = "/api/measurement";
      frame.current = el;
      document.body.append(el);
    });
    return () => {
      cancelled = true;
    };
  }, [path]);
  return null;
}

// Close any consented frames still open in other tabs after signing in.
export function StopMeasurement() {
  useEffect(() => {
    try {
      localStorage.setItem("google-stop", "off");
      localStorage.removeItem("google-stop");
    } catch {}
  }, []);
  return null;
}
