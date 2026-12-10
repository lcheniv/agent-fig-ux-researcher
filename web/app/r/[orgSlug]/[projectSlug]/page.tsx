"use client";

/**
 * Public participant landing — what a researcher's invite link points to.
 *
 * URL: /r/{orgSlug}/{projectSlug}
 *
 * Two responsibilities:
 *   1. Fetch the project's public metadata (name, intro, language, branding,
 *      estimated duration) and render a calm welcome.
 *   2. Let the participant pick a language, click "Start", create a session
 *      against the backend, and bounce into the chat at /r/c/{sessionId}.
 *
 * This page is outside the /app middleware gate — anyone with the URL can
 * load it without an account. Authorization is the URL itself.
 */

import { useEffect, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, Clock, Globe } from "lucide-react";

import { BackgroundLayer } from "@/components/orb";
import { Logo } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";

const LANGUAGES = [
  { code: "en", label: "English" },
  { code: "es", label: "Español" },
  { code: "fr", label: "Français" },
  { code: "pt", label: "Português" },
];

type Landing = {
  project_slug: string;
  org_slug: string;
  project_name: string;
  agent_display_name: string;
  intro_message: string;
  language_default: string;
  brand_logo_url: string | null;
  brand_accent_hex: string | null;
  estimated_minutes: number;
  participant_name: string | null;
};

export default function ParticipantLandingPage() {
  const params = useParams<{ orgSlug: string; projectSlug: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const inviteToken = searchParams.get("invite");

  const [data, setData] = useState<Landing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [language, setLanguage] = useState<string>("en");
  const [consent, setConsent] = useState(false);
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    const qs = inviteToken ? `?invite=${encodeURIComponent(inviteToken)}` : "";
    const url = `/api/saas/r/${params.orgSlug}/${params.projectSlug}${qs}`;
    fetch(url)
      .then(async (r) => {
        if (r.status === 404) throw new Error("This link is no longer active.");
        if (!r.ok) throw new Error(`Could not load (${r.status})`);
        return r.json() as Promise<Landing>;
      })
      .then((d) => {
        setData(d);
        setLanguage(d.language_default || "en");
      })
      .catch((e) => setError(e.message || "Could not load this link."));
  }, [params.orgSlug, params.projectSlug, inviteToken]);

  async function start() {
    if (!data || starting || !consent) return;
    setStarting(true);
    setError(null);
    try {
      const resp = await fetch(
        `/api/saas/r/${data.org_slug}/${data.project_slug}/start`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            language,
            consent_accepted: true,
            invite_token: inviteToken || undefined,
          }),
        }
      );
      if (!resp.ok) throw new Error(`Could not start (${resp.status})`);
      const { session_id } = (await resp.json()) as { session_id: string };
      router.push(`/r/c/${session_id}`);
    } catch (e) {
      setError((e as Error).message);
      setStarting(false);
    }
  }

  // Loading / error states are intentionally minimal — the participant
  // doesn't need diagnostic noise.
  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center px-6"
           style={{ color: "var(--text-primary)" }}>
        <BackgroundLayer />
        <div className="max-w-md text-center space-y-3">
          <h1 className="text-2xl font-semibold">Hmm.</h1>
          <p style={{ color: "var(--text-secondary)" }}>{error}</p>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="min-h-screen flex items-center justify-center"
           style={{ color: "var(--text-tertiary)" }}>
        <BackgroundLayer />
        <span className="text-sm tracking-widest uppercase">Loading…</span>
      </div>
    );
  }

  const accent = data.brand_accent_hex || "var(--accent)";

  return (
    <div className="min-h-screen" style={{ color: "var(--text-primary)" }}>
      <BackgroundLayer />

      <header className="max-w-3xl mx-auto px-6 py-5 flex items-center justify-between">
        {data.brand_logo_url ? (
          <img
            src={data.brand_logo_url}
            alt=""
            className="h-8 w-auto"
          />
        ) : (
          <Logo brand="Nanodwarf" tagline="UX Research" />
        )}
        <ThemeToggle />
      </header>

      <main className="max-w-2xl mx-auto px-6 pt-12 pb-24">
        <p
          className="text-xs uppercase tracking-[0.2em] mb-3"
          style={{ color: "var(--text-tertiary)" }}
        >
          {data.project_name}
        </p>
        <h1 className="text-4xl md:text-5xl font-semibold tracking-tight leading-tight mb-6">
          {data.participant_name
            ? `${data.participant_name.split(" ")[0]}, a short conversation with ${data.agent_display_name}.`
            : `A short conversation with ${data.agent_display_name}.`}
        </h1>
        <p
          className="text-lg leading-relaxed whitespace-pre-line"
          style={{ color: "var(--text-secondary)" }}
        >
          {data.intro_message.replace("{agent_name}", data.agent_display_name)}
        </p>

        <div className="mt-10 flex items-center gap-5 text-sm"
             style={{ color: "var(--text-tertiary)" }}>
          <span className="inline-flex items-center gap-2">
            <Clock className="w-4 h-4" />
            About {data.estimated_minutes} min
          </span>
          <span className="inline-flex items-center gap-2">
            <Globe className="w-4 h-4" />
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="bg-transparent outline-none cursor-pointer"
              style={{ color: "var(--text-secondary)" }}
            >
              {LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>{l.label}</option>
              ))}
            </select>
          </span>
        </div>

        <label
          className="mt-12 flex items-start gap-3 cursor-pointer select-none max-w-xl"
          style={{ color: "var(--text-secondary)" }}
        >
          <input
            type="checkbox"
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
            className="mt-1 w-4 h-4 cursor-pointer flex-shrink-0"
            style={{ accentColor: accent }}
          />
          <span className="text-sm leading-relaxed">
            I agree to participate in this short interview. My responses will be
            saved as a text transcript and shared with the team running the
            research. I can stop at any time, and I can ask for my responses to
            be deleted afterwards.
          </span>
        </label>

        <button
          onClick={start}
          disabled={starting || !consent}
          className="mt-6 inline-flex items-center gap-3 px-8 py-4 rounded-2xl font-semibold text-base transition-transform hover:scale-[1.01] active:scale-[0.99] disabled:opacity-60 disabled:cursor-not-allowed"
          style={{
            background: accent,
            color: "#fff",
            boxShadow: `0 10px 40px -10px ${accent}`,
          }}
        >
          {starting ? "Starting…" : "Start"}
          <ArrowRight className="w-5 h-5" />
        </button>
      </main>
    </div>
  );
}
