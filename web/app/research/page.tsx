"use client";

import Link from "next/link";
import {
  ArrowRight,
  Target,
  Users,
  MessageSquare,
  ShieldCheck,
  Mail,
  Sparkles,
} from "lucide-react";

import { BackgroundLayer, HeroOrb } from "@/components/orb";
import { Logo } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { ChatDemo } from "@/components/chat-demo";

export default function NanodwarfLandingPage() {
  return (
    <div className="min-h-screen" style={{ color: "var(--text-primary)" }}>
      <BackgroundLayer />

      {/* Header — keeps tap targets comfortable on phones */}
      <header className="max-w-6xl mx-auto px-4 sm:px-6 py-4 sm:py-5 flex items-center justify-between">
        <Logo brand="Nanodwarf" tagline="UX Research" />
        <nav className="flex items-center gap-1 sm:gap-2">
          <Link
            href="/login"
            className="text-sm px-3 sm:px-4 py-2 rounded-lg transition-colors"
            style={{ color: "var(--text-secondary)" }}
          >
            Log in
          </Link>
          <Link
            href="/signup"
            className="text-sm font-medium px-3 sm:px-4 py-2 rounded-lg glass-glow whitespace-nowrap"
            style={{
              background: "var(--accent-grad)",
              color: "var(--text-on-accent, white)",
            }}
          >
            Start free
          </Link>
          <ThemeToggle className="ml-0.5 sm:ml-1" />
        </nav>
      </header>

      {/* Hero — tighter vertical rhythm on phones */}
      <section className="max-w-3xl mx-auto px-5 sm:px-6 pt-6 sm:pt-12 pb-10 sm:pb-14 text-center">
        <div className="scale-[0.78] sm:scale-100 origin-top -mb-4 sm:mb-0">
          <HeroOrb />
        </div>
        <p
          className="text-[10px] sm:text-xs uppercase tracking-[0.22em] sm:tracking-[0.25em] mb-3"
          style={{ color: "var(--text-tertiary)" }}
        >
          UX research, on tap
        </p>
        <h1
          className="text-[34px] leading-[1.06] sm:text-5xl sm:leading-[1.05] font-bold tracking-tight mb-4 sm:mb-5"
          style={{ color: "var(--text-primary)" }}
        >
          An AI researcher <br className="hidden sm:block" />
          you send to every customer.
        </h1>
        <p
          className="text-[15px] sm:text-lg leading-[1.55] sm:leading-relaxed max-w-xl mx-auto mb-7 sm:mb-8"
          style={{ color: "var(--text-secondary)" }}
        >
          Set a topic. Share the link. Get back synthesized insights.
        </p>
        <div className="flex items-center justify-center">
          <Link
            href="/signup"
            className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl font-medium glass-glow w-full sm:w-auto max-w-xs"
            style={{
              background: "var(--accent-grad)",
              color: "var(--text-on-accent, white)",
            }}
          >
            Start your first study <ArrowRight size={16} />
          </Link>
        </div>
      </section>

      {/* How it works — three crisp steps */}
      <section
        id="how-it-works"
        className="max-w-5xl mx-auto px-5 sm:px-6 pb-12 sm:pb-16 scroll-mt-12"
      >
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
          <Step
            n={1}
            icon={<Target size={18} />}
            title="Set the topic."
            body="Tell Nanodwarf what you want to learn."
          />
          <Step
            n={2}
            icon={<Users size={18} />}
            title="Add audience context."
            body="Who you're talking to and what you care about."
          />
          <Step
            n={3}
            icon={<MessageSquare size={18} />}
            title="Share the link."
            body="Nanodwarf interviews them and synthesizes the insights."
          />
        </div>
      </section>

      {/* Live demo — watch Nanodwarf work */}
      <section className="max-w-3xl mx-auto px-5 sm:px-6 pb-12 sm:pb-20">
        <div className="text-center mb-5 sm:mb-6">
          <p
            className="text-[10px] sm:text-xs uppercase tracking-[0.22em] sm:tracking-[0.25em] mb-2"
            style={{ color: "var(--text-tertiary)" }}
          >
            See it in action
          </p>
          <h2
            className="text-xl sm:text-3xl font-semibold tracking-tight"
            style={{ color: "var(--text-primary)" }}
          >
            Pick a topic. Watch Nano dig in.
          </h2>
        </div>
        <ChatDemo />
      </section>

      {/* Trust strip — wraps nicely on phones */}
      <section className="max-w-3xl mx-auto px-5 sm:px-6 pb-10 sm:pb-16 text-center">
        <div
          className="flex flex-col sm:flex-row sm:flex-wrap items-center justify-center gap-y-2 sm:gap-x-6 text-[13px] sm:text-sm"
          style={{ color: "var(--text-tertiary)" }}
        >
          <span className="inline-flex items-center gap-2">
            <ShieldCheck size={14} /> Encrypted in transit and at rest
          </span>
          <span className="inline-flex items-center gap-2">
            <Mail size={14} /> Branded participant experience
          </span>
          <span className="inline-flex items-center gap-2">
            <Sparkles size={14} /> Free to start. No card required.
          </span>
        </div>
      </section>

      <footer
        className="max-w-6xl mx-auto px-5 sm:px-6 py-6 sm:py-8 text-xs flex items-center justify-between"
        style={{ color: "var(--text-tertiary)" }}
      >
        <span>© {new Date().getFullYear()} Nanodwarf</span>
        <span className="flex items-center gap-4">
          <Link href="/login" className="hover:opacity-80">Log in</Link>
          <Link href="/signup" className="hover:opacity-80">Sign up</Link>
        </span>
      </footer>
    </div>
  );
}

// ── Step card ────────────────────────────────────────────────────────────────

function Step({
  n,
  icon,
  title,
  body,
}: {
  n: number;
  icon: React.ReactNode;
  title: string;
  body: string;
}) {
  return (
    <div className="glass rounded-2xl p-5 shimmer transition-transform hover:-translate-y-0.5">
      <div className="flex items-center gap-3 mb-3">
        <div
          className="w-9 h-9 rounded-lg flex items-center justify-center"
          style={{ background: "var(--chip-bg)", color: "var(--accent)" }}
        >
          {icon}
        </div>
        <span
          className="text-xs uppercase tracking-[0.18em] font-medium"
          style={{ color: "var(--text-tertiary)" }}
        >
          Step {n}
        </span>
      </div>
      <h3
        className="text-base font-semibold mb-1"
        style={{ color: "var(--text-primary)" }}
      >
        {title}
      </h3>
      <p
        className="text-sm leading-relaxed"
        style={{ color: "var(--text-secondary)" }}
      >
        {body}
      </p>
    </div>
  );
}
