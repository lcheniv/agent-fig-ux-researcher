"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { signIn } from "next-auth/react";
import { ArrowRight, Loader2 } from "lucide-react";

import { BackgroundLayer } from "@/components/orb";
import { Logo } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { GoogleIcon } from "@/components/google-icon";

export default function SignupPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const resp = await fetch("/api/saas/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, name: name || null }),
      });

      if (!resp.ok) {
        const body = await resp.json().catch(() => ({}));
        throw new Error(body.detail || "Sign up failed");
      }

      // Account created — exchange the credentials for an Auth.js session
      const signin = await signIn("credentials", {
        email,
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
            Create your account
          </h1>
          <p className="text-sm mb-6" style={{ color: "var(--text-secondary)" }}>
            10 free interviews to get started.
          </p>

          <form onSubmit={onSubmit} className="space-y-3">
            <Field label="Your name (optional)">
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoComplete="name"
                className="w-full px-4 py-3 rounded-xl outline-none transition-colors"
                style={{
                  background: "var(--bg-surface)",
                  border: "1px solid var(--border)",
                  color: "var(--text-primary)",
                }}
              />
            </Field>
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
            <Field label="Password (min 8 chars)">
              <input
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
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
              {loading ? <Loader2 size={16} className="animate-spin" /> : <ArrowRight size={16} />}
              {loading ? "Creating account…" : "Create account"}
            </button>
          </form>

          {process.env.NEXT_PUBLIC_GOOGLE_OAUTH_ENABLED === "true" && (
            <>
              <Divider />
              <button
                onClick={() => signIn("google", { callbackUrl: "/app" })}
                className="w-full inline-flex items-center justify-center gap-2.5 px-5 py-3 rounded-xl font-medium glass"
                style={{ color: "var(--text-primary)" }}
              >
                <GoogleIcon />
                Continue with Google
              </button>
            </>
          )}

          <p
            className="text-sm mt-6 text-center"
            style={{ color: "var(--text-tertiary)" }}
          >
            Already have an account?{" "}
            <Link href="/login" className="underline underline-offset-2" style={{ color: "var(--accent)" }}>
              Log in
            </Link>
          </p>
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

function Divider() {
  return (
    <div className="my-5 flex items-center gap-3" aria-hidden="true">
      <div className="flex-1 h-px" style={{ background: "var(--border)" }} />
      <span className="text-xs uppercase tracking-wider" style={{ color: "var(--text-tertiary)" }}>
        or
      </span>
      <div className="flex-1 h-px" style={{ background: "var(--border)" }} />
    </div>
  );
}
