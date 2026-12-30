"use client";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { optedOut } from "../lib/visitor";

function entry() {
  if (document.referrer) {
    try {
      const u = new URL(document.referrer);
      if (u.origin === location.origin) return ["", "internal"];
      for (const host of [
        "google.com",
        "google.co.kr",
        "naver.com",
        "daum.net",
        "bing.com",
        "x.com",
        "t.co",
      ]) {
        if (u.hostname === host || u.hostname.endsWith("." + host))
          return ["https://" + host + "/", host];
      }
      return ["", "other"];
    } catch {
      return ["", "other"];
    }
  }
  return ["", "direct"];
}

type View = [string, string, string];
type Frame = Window & { view?: (...args: View) => void };

export function Measurement() {
  const path = usePathname();
  const frame = useRef<HTMLIFrameElement | null>(null);
  const previous = useRef("");
  const queue = useRef<View[]>([]);
  useEffect(() => {
    function stop() {
      frame.current?.remove();
      frame.current = null;
      queue.current = [];
    }
    function check() {
      if (optedOut(document.cookie)) {
        stop();
        localStorageSafe();
      }
    }
    function localStorageSafe() {
      try {
        if (localStorage.getItem("analytics-off") !== "1")
          localStorage.setItem("analytics-off", "1");
      } catch {}
    }
    check();
    if (!optedOut(document.cookie))
      try {
        localStorage.removeItem("analytics-off");
      } catch {}
    window.addEventListener("storage", check);
    window.addEventListener("pageshow", check);
    document.addEventListener("visibilitychange", check);
    window.cookieStore?.addEventListener("change", check);
    return () => {
      window.removeEventListener("storage", check);
      window.removeEventListener("pageshow", check);
      document.removeEventListener("visibilitychange", check);
      window.cookieStore?.removeEventListener("change", check);
      stop();
      previous.current = "";
    };
  }, []);
  useEffect(() => {
    const last = previous.current;
    if (path === last) return;
    previous.current = path;
    if (
      optedOut(document.cookie) ||
      (path.startsWith("/article/") &&
        document
          .querySelector("[data-public-article]")
          ?.getAttribute("data-public-article") !== path.slice(9)) ||
      !/^\/(?:(?:articles|features|books|concepts|about)|article\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})?$/.test(
        path,
      )
    ) {
      frame.current?.remove();
      frame.current = null;
      queue.current = [];
      return;
    }
    const [ref, source] = last ? ["", "internal"] : entry();
    queue.current.push([path, ref, source]);
    function flush() {
      const target = frame.current?.contentWindow as Frame | null;
      if (!target?.view || optedOut(document.cookie)) return;
      for (const args of queue.current.splice(0)) target.view(...args);
    }
    if (frame.current) {
      flush();
      return;
    }
    const el = document.createElement("iframe");
    el.hidden = true;
    el.title = "방문 통계";
    el.referrerPolicy = "no-referrer";
    el.onload = flush;
    el.src = "/api/measurement";
    frame.current = el;
    document.body.append(el);
  }, [path]);
  return null;
}
