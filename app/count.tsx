"use client";
import { useEffect } from "react";
import { classify, enabled, memberCookie, optedOut } from "../lib/visitor";
import { koreaDay } from "../lib/trend-metrics";

let navigated = false;
export function Count({
  id,
  content = false,
}: {
  id: string;
  content?: boolean;
}) {
  useEffect(() => {
    let disposed = false;
    let close: (() => void) | undefined;
    // React's strict-mode probe unmounts before the first microtask.
    queueMicrotask(() => {
      if (disposed) return;
      const internal = navigated;
      navigated = true;
      if (
        document.querySelector("main[data-editor]") ||
        id.startsWith("reading-")
      )
        return;
      const day = koreaDay();
      const allowed = () => !optedOut(document.cookie);
      const send = (event: string, extra: object = {}) => {
        const personal = event.startsWith("member");
        if (
          personal
            ? !content || !enabled(document.cookie, memberCookie)
            : !allowed()
        )
          return;
        const body = JSON.stringify({
          event,
          nonce: crypto.randomUUID(),
          ...(personal ? {} : { id, day, ...extra }),
        });
        void fetch("/api/audience/event", {
          method: "POST",
          credentials: "same-origin",
          keepalive: true,
          referrerPolicy: "no-referrer",
          headers: { "X-Reader-Event":"1", "Content-Type": "application/json" },
          body,
        }).catch(() => {});
      };
      send("view", {
        source: internal
          ? "internal"
          : classify(
              document.referrer,
              location.origin,
              new URLSearchParams(location.search).get("utm_source"),
            ),
      });
      send("memberView");
      const article = document.querySelector("main article");
      const scope = content ? article : document.querySelector("main");
      let lastClick = -Infinity;
      function click(e: Event) {
        const link = e.target instanceof Element ? e.target.closest("a") : null;
        if (!link || !e.isTrusted || (e instanceof MouseEvent && e.button > 1))
          return;
        const naver = link.pathname === "/api/audience/" + id;
        if (
          !naver &&
          (link.origin === location.origin || !/^https?:$/.test(link.protocol))
        )
          return;
        if (performance.now() - lastClick < 500) return;
        lastClick = performance.now();
        send(naver ? "naver" : "outbound");
        if (naver) send("memberClick");
      }
      scope?.addEventListener("click", click);
      scope?.addEventListener("auxclick", click);
      let start: number | null = null,
        total = 0,
        sent = 0,
        timed = false,
        measured = false,
        read30 = false,
        highest = 0;
      const active = () =>
        document.visibilityState === "visible" &&
        document.hasFocus() &&
        allowed();
      const thresholds = [25, 50, 75, 90];
      function sample() {
        if (!active()) return;
        if (start === null) start = performance.now();
        if (!content || !article) return;
        const rect = article.getBoundingClientRect();
        const end =
          article.querySelector("[data-end]")?.getBoundingClientRect().top ??
          rect.bottom;
        const height = end - rect.top;
        if (height > 0 && rect.top < innerHeight && end > 0)
          highest = Math.max(
            highest,
            Math.min(100, ((innerHeight - rect.top) * 100) / height),
          );
      }
      const reached = new Set<number>();
      function flush() {
        if (start !== null) {
          total += performance.now() - start;
          start = null;
        }
        if (!allowed()) return;
        const now = Math.min(86400, Math.floor(total / 1000)),
          seconds = now - sent;
        const reach = thresholds.filter((v) => highest >= v && !reached.has(v));
        const first = !timed && total > 0,
          scroll = !measured && highest > 0,
          long = !read30 && now >= 30;
        if (seconds || first || scroll || reach.length || long) {
          send("engagement", {
            timed: first,
            seconds,
            measured: scroll,
            reach: reach.map(String),
            read30: long,
          });
          timed ||= first;
          measured ||= scroll;
          read30 ||= long;
          sent = now;
          reach.forEach((v) => reached.add(v));
        }
      }
      function change() {
        if (active()) sample();
        else flush();
      }
      function checkpoint() {
        sample();
        flush();
        sample();
      }
      requestAnimationFrame(() => {
        if (!disposed) sample();
      });
      const timer = setInterval(checkpoint, 30000);
      document.addEventListener("visibilitychange", change);
      window.addEventListener("focus", change);
      window.addEventListener("blur", flush);
      window.addEventListener("pageshow", change);
      window.addEventListener("pagehide", flush);
      window.addEventListener("scroll", sample, { passive: true });
      window.addEventListener("resize", sample);
      close = () => {
        clearInterval(timer);
        flush();
        document.removeEventListener("visibilitychange", change);
        window.removeEventListener("focus", change);
        window.removeEventListener("blur", flush);
        window.removeEventListener("pageshow", change);
        window.removeEventListener("pagehide", flush);
        window.removeEventListener("scroll", sample);
        window.removeEventListener("resize", sample);
        scope?.removeEventListener("click", click);
        scope?.removeEventListener("auxclick", click);
      };
    });
    return () => {
      disposed = true;
      close?.();
    };
  }, [id, content]);
  return null;
}
