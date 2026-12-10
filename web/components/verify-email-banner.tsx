"use client";

import { useState } from "react";
import { Mail, Check, Loader2 } from "lucide-react";

type Props = {
  email: string;
};

export function VerifyEmailBanner({ email }: Props) {
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");

  async function resend() {
    setState("sending");
    try {
      const resp = await fetch("/api/saas/auth/verify/resend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      if (!resp.ok) throw new Error(String(resp.status));
      setState("sent");
    } catch {
      setState("error");
    }
  }

  return (
    <div
      className="mt-6 rounded-xl px-4 py-3 text-sm flex flex-col sm:flex-row sm:items-center gap-3"
      style={{ background: "var(--chip-bg)" }}
    >
      <div className="flex items-start gap-3 flex-1">
        <Mail size={16} className="mt-0.5 flex-shrink-0" style={{ color: "var(--accent)" }} />
        <div style={{ color: "var(--text-secondary)" }}>
          <strong style={{ color: "var(--text-primary)" }}>Confirm your email.</strong>{" "}
          We&apos;ll send a verification link to <code>{email}</code>. Confirming
          unlocks invite sending and other team features.
        </div>
      </div>

      {state === "sent" ? (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg whitespace-nowrap"
          style={{ background: "var(--bg-surface)", color: "var(--success, #22c55e)" }}>
          <Check size={13} /> Email on the way
        </span>
      ) : (
        <button
          onClick={resend}
          disabled={state === "sending"}
          className="inline-flex items-center justify-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg transition-colors whitespace-nowrap disabled:opacity-60"
          style={{
            background: "var(--accent-grad)",
            color: "var(--text-on-accent, white)",
          }}
        >
          {state === "sending" ? <Loader2 size={13} className="animate-spin" /> : <Mail size={13} />}
          {state === "sending" ? "Sending…" : state === "error" ? "Try again" : "Send verification email"}
        </button>
      )}
    </div>
  );
}
