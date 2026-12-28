"use client";
import { useEffect } from "react";
import { progress } from "./member-actions";
export function Reading({ id, resume }: { id: string; resume: number }) {
  useEffect(() => {
    if (resume) document.getElementById("block-" + resume)?.scrollIntoView();
    let lastIndex = -1;
    let timer: ReturnType<typeof setTimeout>;
    function record() {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const nodes = Array.from(
          document.querySelectorAll("article [id^=block-]"),
        );
        const index =
          nodes.filter(
            (n) => n.getBoundingClientRect().top < innerHeight * 0.33,
          ).length - 1;
        const current = Math.max(0, index);
        if (lastIndex === current) return;
        lastIndex = current;
        progress(id, current).catch(() => {
          if (lastIndex === current) lastIndex = -1;
        });
      }, 450);
    }
    record();
    window.addEventListener("scroll", record);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("scroll", record);
    };
  }, [id, resume]);
  return null;
}
