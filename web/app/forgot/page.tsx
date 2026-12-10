"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowLeft, Loader2, Mail, Check } from "lucide-react";

import { BackgroundLayer } from "@/components/orb";
import { Logo } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const resp = await fetch("/api/saas/auth/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      if (!resp.ok) throw new Error(`Could not send reset link (${resp.status})`);
      setSent(true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col" style={{ color: "var(--text-primary)" }}>
      <BackgroundLayer />

      <header className="max-w-md mx-auto w-full px-5 sm:px-6 py-5 sm:py-6 flex items-center justify-between">
        <Link href="/research"><Logo brand="Nanodwarf" tagline="UX Research" /></Link>
        <ThemeToggle />
      </header>

      <main className="flex-1 flex items-center justify-center px-5 sm:px-6 pb-10 sm:pb-12">
        <div className="w-full max-w-md glass rounded-2xl p-6 sm:p-7">
          <h1
            className="text-2xl font-bold tracking-tight mb-2"
            style={{ color: "var(--text-primary)" }}
          >
            Reset your password
          </h1>
          <p className="text-sm mb-6" style={{ color: "var(--text-secondary)" }}>
            Enter your email and we'll send you a link to set a new one.
          </p>

          {sent ? (
            <div
              className="rounded-xl px-4 py-5 text-sm flex items-start gap-3"
              style={{ background: "var(--chip-bg)", color: "var(--text-primary)" }}
            >
              <Check size={18} className="mt-0.5 flex-shrink-0" style={{ color: "var(--accent)" }} />
              <div>
                <div className="font-medium mb-1">Check your inbox</div>
                <div style={{ color: "var(--text-secondary)" }}>
                  If <strong>{email}</strong> matches an account, you'll get a
                  reset link in a moment. It expires in 1 hour.
                </div>
              </div>
            </div>
          ) : (
            <>
              <form onSubmit={onSubmit} className="space-y-3">
                <label className="block">
                  <span
                    className="text-xs uppercase tracking-wider block mb-1.5"
                    style={{ color: "var(--text-tertiary)" }}
                  >
                    Email
                  </span>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    autoComplete="email"
                    autoFocus
                    className="w-full px-4 py-3 rounded-xl outline-none"
                    style={{
                      background: "var(--bg-surface)",
                      border: "1px solid var(--border)",
                      color: "var(--text-primary)",
                    }}
                  />
                </label>

                {error && (
                  <div
                    className="text-sm rounded-lg px-3 py-2"
                    style={{ background: "var(--error-bg, #fee)", color: "var(--error, #c00)" }}
                  >
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading || !email}
                  className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl font-medium glass-glow disabled:opacity-60"
                  style={{
                    background: "var(--accent-grad)",
                    color: "var(--text-on-accent, white)",
                  }}
                >
                  {loading ? <Loader2 size={16} className="animate-spin" /> : <Mail size={16} />}
                  {loading ? "Sending…" : "Email me a reset link"}
                </button>
              </form>
            </>
          )}

          <Link
            href="/login"
            className="mt-6 inline-flex items-center gap-1.5 text-sm transition-opacity hover:opacity-80"
            style={{ color: "var(--text-tertiary)" }}
          >
            <ArrowLeft size={14} /> Back to log in
          </Link>
        </div>
      </main>
    </div>
  );
}
