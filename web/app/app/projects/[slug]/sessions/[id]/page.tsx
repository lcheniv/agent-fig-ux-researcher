import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, MessageSquare, Star, Clock, Flag } from "lucide-react";

import { auth } from "@/auth";
import { BackgroundLayer } from "@/components/orb";
import { Logo } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { getSessionServer } from "@/lib/saas-server";

export const dynamic = "force-dynamic";

export default async function SessionTranscriptPage({
  params,
}: {
  params: Promise<{ slug: string; id: string }>;
}) {
  const session = await auth();
  if (!session?.user) redirect("/login");

  const { slug, id } = await params;

  let data;
  try {
    data = await getSessionServer(slug, id);
  } catch (e) {
    if ((e as Error).message.includes("404")) notFound();
    throw e;
  }

  const { session: s, messages } = data;
  const started = new Date(s.created_at);
  const ended = s.completed_at ? new Date(s.completed_at) : null;
  const durationMin = ended
    ? Math.max(1, Math.round((ended.getTime() - started.getTime()) / 60000))
    : null;

  return (
    <div className="min-h-screen" style={{ color: "var(--text-primary)" }}>
      <BackgroundLayer />

      <header className="max-w-4xl mx-auto px-6 py-5 flex items-center justify-between">
        <Logo brand="Nanodwarf" tagline="UX Research" />
        <div className="flex items-center gap-2">
          <Link
            href={`/app/projects/${slug}/sessions`}
            className="text-sm inline-flex items-center gap-2"
            style={{ color: "var(--text-secondary)" }}
          >
            <ArrowLeft size={14} /> All sessions
          </Link>
          <ThemeToggle />
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-6 pt-4 pb-16">
        {/* Header card — who, what, when */}
        <div className="glass rounded-2xl p-6 mb-6">
          <div className="flex items-start justify-between flex-wrap gap-3 mb-4">
            <div>
              <h1 className="text-2xl font-bold tracking-tight">
                {s.participant_name || "Anonymous participant"}
              </h1>
              {s.participant_role && (
                <p
                  className="text-sm mt-1"
                  style={{ color: "var(--text-secondary)" }}
                >
                  {s.participant_role}
                </p>
              )}
            </div>
            <StatusBadge status={s.status} />
          </div>

          <div
            className="grid sm:grid-cols-4 gap-4 text-sm"
            style={{ color: "var(--text-secondary)" }}
          >
            <Stat icon={<MessageSquare size={14} />} label="Turns">
              {s.message_count}
            </Stat>
            <Stat icon={<Clock size={14} />} label="Duration">
              {durationMin ? `${durationMin} min` : "In progress"}
            </Stat>
            <Stat icon={<Star size={14} />} label="Rating">
              {s.feedback_rating ?? "—"}
            </Stat>
            <Stat icon={<Flag size={14} />} label="Started">
              {started.toLocaleDateString()}
            </Stat>
          </div>

          {s.feedback_text && (
            <div
              className="mt-5 pt-5"
              style={{ borderTop: "1px solid var(--border)" }}
            >
              <p
                className="text-xs uppercase tracking-wider mb-1.5"
                style={{ color: "var(--text-tertiary)" }}
              >
                Participant feedback
              </p>
              <p className="text-sm italic">"{s.feedback_text}"</p>
            </div>
          )}
        </div>

        {/* Transcript */}
        <section className="space-y-3">
          {messages.length === 0 ? (
            <p
              className="text-center text-sm py-10"
              style={{ color: "var(--text-tertiary)" }}
            >
              No messages in this session yet.
            </p>
          ) : (
            messages.map((m, i) => (
              <Bubble key={i} role={m.role} content={m.content} time={m.created_at} />
            ))
          )}
        </section>
      </main>
    </div>
  );
}

function Stat({
  icon,
  label,
  children,
}: {
  icon: React.ReactNode;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div
        className="flex items-center gap-1.5 text-xs uppercase tracking-wider mb-1"
        style={{ color: "var(--text-tertiary)" }}
      >
        {icon} {label}
      </div>
      <div style={{ color: "var(--text-primary)" }}>{children}</div>
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const color =
    status === "complete"
      ? "var(--accent)"
      : status === "active"
        ? "#22c55e"
        : "var(--text-tertiary)";
  return (
    <span
      className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full"
      style={{ background: "var(--chip-bg)", color }}
    >
      {status}
    </span>
  );
}

function Bubble({
  role,
  content,
  time,
}: {
  role: "assistant" | "user";
  content: string;
  time: string;
}) {
  const isUser = role === "user";
  return (
    <div className={isUser ? "flex justify-end" : "flex justify-start"}>
      <div className="max-w-[80%]">
        <div
          className="px-4 py-3 rounded-2xl text-[15px] leading-relaxed whitespace-pre-wrap"
          style={
            isUser
              ? { background: "var(--accent)", color: "#fff" }
              : { background: "var(--bg-surface)", color: "var(--text-primary)" }
          }
        >
          {content}
        </div>
        <div
          className={`text-[10px] mt-1 ${isUser ? "text-right" : "text-left"}`}
          style={{ color: "var(--text-tertiary)" }}
        >
          {new Date(time).toLocaleTimeString(undefined, {
            hour: "2-digit",
            minute: "2-digit",
          })}
        </div>
      </div>
    </div>
  );
}
