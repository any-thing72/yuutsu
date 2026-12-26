"use client";
import { useState } from "react";
import { saveX } from "./x-action";
export function XForm({ children }: { children: React.ReactNode }) {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  return (
    <form
      className="stack"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        const data = new FormData(e.currentTarget);
        data.set("op", "save");
        setBusy(true);
        try {
          const message = await saveX(data);
          if (message) setError(message);
        } finally {
          setBusy(false);
        }
      }}
    >
      {children}
      {error && <small role="alert">{error}</small>}
    </form>
  );
}
