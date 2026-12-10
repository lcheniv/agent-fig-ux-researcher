"use client";

import { useState, type FormEvent, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { signIn } from "next-auth/react";
import { ArrowRight, Loader2, Lock } from "lucide-react";

import { BackgroundLayer } from "@/components/orb";
import { Logo } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";

function ResetInner() {
  const router = useRouter();
  const params = useSearchParams();
  const token = params.get("token") || "";

  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Surface a missing-token state up front rather than waiting for the API
  // to fail. This is the case where someone hit /reset without coming from
  // an email link.
  if (!token) {
    return (
      <Card>
        <h1
          className="text-2xl font-bold tracking-tight mb-2"
          style={{ color: "var(--text-primary)" }}
        >
          That link is incomplete
        </h1>
        <p className="text-sm mb-6" style={{ color: "var(--text-secondary)" }}>
          Reset links are one-time and expire in an hour. Request a new one
          and try again.
        </p>
        <Link
          href="/forgot"
          className="inline-flex items-center gap-2 px-5 py-3 rounded-xl font-medium glass-glow"
          style={{
            background: "var(--accent-grad)",
            color: "var(--text-on-accent, white)",
          }}
        >
          Request a new link <ArrowRight size={16} />
        </Link>
      </Card>
    );
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (password.length < 8) {
      setError("Password needs to be at least 8 characters.");
      return;
    }
    if (password !== confirm) {
      setError("Passwords don't match.");
      return;
    }

    setLoading(true);
    try {
      const resp = await fetch("/api/saas/auth/reset/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, new_password: password }),
      });
      if (!resp.ok) {
        const body = await resp.json().catch(() => ({}));
        throw new Error(body.detail || "Could not reset password");
      }
      const data = await resp.json();

      // Hand the new credentials to Auth.js so the Next.js session is in sync
      // with the backend JWT we just got. After this signIn the user lands
      // on /app already authenticated.
      const signin = await signIn("credentials", {
        email: data.user.email,
        password,
        mode: "password",
        redirect: false,
      });
      if (signin?.error) throw new Error(signin.error);

      router.push("/app");
    } catch (err) {
      setError((err as Error).message);
      setLoading(false);
    }
  }

  return (
    <Card>
      <h1
        className="text-2xl font-bold tracking-tight mb-2"
        style={{ color: "var(--text-primary)" }}
      >
        Set a new password
      </h1>
      <p className="text-sm mb-6" style={{ color: "var(--text-secondary)" }}>
        Pick something you'll remember. At least 8 characters.
      </p>

      <form onSubmit={onSubmit} className="space-y-3">
        <Field label="New password">
          <input
            type="password"
            required
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
            autoFocus
            className="w-full px-4 py-3 rounded-xl outline-none"
            style={{
              background: "var(--bg-surface)",
              border: "1px solid var(--border)",
              color: "var(--text-primary)",
            }}
          />
        </Field>
        <Field label="Confirm new password">
          <input
            type="password"
            required
            minLength={8}
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            autoComplete="new-password"
            className="w-full px-4 py-3 rounded-xl outline-none"
            style={{
              background: "var(--bg-surface)",
              border: "1px solid var(--border)",
              color: "var(--text-primary)",
            }}
          />
        </Field>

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
          disabled={loading}
          className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl font-medium glass-glow disabled:opacity-60"
          style={{
            background: "var(--accent-grad)",
            color: "var(--text-on-accent, white)",
          }}
        >
          {loading ? <Loader2 size={16} className="animate-spin" /> : <Lock size={16} />}
          {loading ? "Saving…" : "Save new password"}
        </button>
      </form>
    </Card>
  );
}

// ── Layout primitives ──────────────────────────────────────────────────────

function Card({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen flex flex-col" style={{ color: "var(--text-primary)" }}>
      <BackgroundLayer />

      <header className="max-w-md mx-auto w-full px-5 sm:px-6 py-5 sm:py-6 flex items-center justify-between">
        <Link href="/research"><Logo brand="Nanodwarf" tagline="UX Research" /></Link>
        <ThemeToggle />
      </header>

      <main className="flex-1 flex items-center justify-center px-5 sm:px-6 pb-10 sm:pb-12">
        <div className="w-full max-w-md glass rounded-2xl p-6 sm:p-7">{children}</div>
      </main>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span
        className="text-xs uppercase tracking-wider block mb-1.5"
        style={{ color: "var(--text-tertiary)" }}
      >
        {label}
      </span>
      {children}
    </label>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={null}>
      <ResetInner />
    </Suspense>
  );
}
