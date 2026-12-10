"use client";

import { useState, type FormEvent, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { signIn } from "next-auth/react";
import { ArrowRight, Loader2, Mail, Check } from "lucide-react";

import { BackgroundLayer } from "@/components/orb";
import { Logo } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { GoogleIcon } from "@/components/google-icon";

function LoginInner() {
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get("next") || "/app";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [magicSent, setMagicSent] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    const result = await signIn("credentials", {
      email,
      password,
      mode: "password",
      redirect: false,
    });
    if (result?.error) {
      setError("Invalid email or password");
      setLoading(false);
      return;
    }
    router.push(next);
  }

  async function onMagicLink() {
    setError(null);
    if (!email) {
      setError("Enter your email above first");
      return;
    }
    setLoading(true);
    const resp = await fetch("/api/saas/auth/magic", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    });
    setLoading(false);
    if (resp.ok) {
      setMagicSent(true);
    } else {
      setError("Could not send sign-in link");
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
            Welcome back
          </h1>
          <p className="text-sm mb-6" style={{ color: "var(--text-secondary)" }}>
            Log in to keep your research moving.
          </p>

          {magicSent ? (
            <div
              className="rounded-xl px-4 py-5 text-sm flex items-start gap-3"
              style={{ background: "var(--chip-bg)", color: "var(--text-primary)" }}
            >
              <Check size={18} className="mt-0.5 flex-shrink-0" style={{ color: "var(--accent)" }} />
              <div>
                <div className="font-medium mb-1">Check your inbox</div>
                <div style={{ color: "var(--text-secondary)" }}>
                  We sent a one-time sign-in link to <strong>{email}</strong>. It
                  expires in 15 minutes.
                </div>
              </div>
            </div>
          ) : (
            <>
              <form onSubmit={onSubmit} className="space-y-3">
                <Field label="Email">
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    autoComplete="email"
                    className="w-full px-4 py-3 rounded-xl outline-none"
                    style={{
                      background: "var(--bg-surface)",
                      border: "1px solid var(--border)",
                      color: "var(--text-primary)",
                    }}
                  />
                </Field>
                <Field label="Password">
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="current-password"
                    className="w-full px-4 py-3 rounded-xl outline-none"
                    style={{
                      background: "var(--bg-surface)",
                      border: "1px solid var(--border)",
                      color: "var(--text-primary)",
                    }}
                  />
                </Field>
                <div className="flex justify-end -mt-1">
                  <Link
                    href="/forgot"
                    className="text-xs transition-opacity hover:opacity-80"
                    style={{ color: "var(--text-tertiary)" }}
                  >
                    Forgot password?
                  </Link>
                </div>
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
                  {loading ? <Loader2 size={16} className="animate-spin" /> : <ArrowRight size={16} />}
                  {loading ? "Signing in…" : "Log in"}
                </button>
              </form>

              <button
                onClick={onMagicLink}
                disabled={loading}
                className="w-full mt-3 px-5 py-3 rounded-xl font-medium glass inline-flex items-center justify-center gap-2"
                style={{ color: "var(--text-primary)" }}
              >
                <Mail size={16} /> Email me a sign-in link
              </button>

              {process.env.NEXT_PUBLIC_GOOGLE_OAUTH_ENABLED === "true" && (
                <button
                  onClick={() => signIn("google", { callbackUrl: next })}
                  className="w-full mt-3 inline-flex items-center justify-center gap-2.5 px-5 py-3 rounded-xl font-medium glass"
                  style={{ color: "var(--text-primary)" }}
                >
                  <GoogleIcon />
                  Continue with Google
                </button>
              )}

              <p
                className="text-sm mt-6 text-center"
                style={{ color: "var(--text-tertiary)" }}
              >
                No account yet?{" "}
                <Link href="/signup" className="underline underline-offset-2" style={{ color: "var(--accent)" }}>
                  Create one
                </Link>
              </p>
            </>
          )}
        </div>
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

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginInner />
    </Suspense>
  );
}
