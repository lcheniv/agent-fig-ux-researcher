import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, MessageSquare, Star } from "lucide-react";

import { auth } from "@/auth";
import { BackgroundLayer } from "@/components/orb";
import { Logo } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { getProjectServer, listSessionsServer } from "@/lib/saas-server";

export const dynamic = "force-dynamic";

export default async function ProjectSessionsPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const session = await auth();
  if (!session?.user) redirect("/login");

  const { slug } = await params;

  let project;
  let data;
  try {
    [project, data] = await Promise.all([
      getProjectServer(slug),
      listSessionsServer(slug, { limit: 100 }),
    ]);
  } catch (e) {
    if ((e as Error).message.includes("404")) notFound();
    throw e;
  }

  const { sessions, total } = data;

  return (
    <div className="min-h-screen" style={{ color: "var(--text-primary)" }}>
      <BackgroundLayer />

      <header className="max-w-5xl mx-auto px-6 py-5 flex items-center justify-between">
        <Logo brand="Nanodwarf" tagline="UX Research" />
        <div className="flex items-center gap-2">
          <Link
            href={`/app/projects/${project.slug}`}
            className="text-sm inline-flex items-center gap-2"
            style={{ color: "var(--text-secondary)" }}
          >
            <ArrowLeft size={14} /> Project hub
          </Link>
          <ThemeToggle />
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-6 pt-4 pb-16">
        <div className="mb-8">
          <p
            className="text-xs uppercase tracking-[0.2em] mb-1"
            style={{ color: "var(--text-tertiary)" }}
          >
            {project.name}
          </p>
          <h1 className="text-3xl font-bold tracking-tight">Sessions</h1>
          <p className="mt-2 text-sm" style={{ color: "var(--text-secondary)" }}>
            {total === 0
              ? "No participant sessions yet — share the public link to start collecting responses."
              : `${total} session${total === 1 ? "" : "s"} total.`}
          </p>
        </div>

        {sessions.length === 0 ? (
          <EmptyState slug={project.slug} />
        ) : (
          <div className="glass rounded-2xl overflow-hidden">
            <table className="w-full text-sm">
              <thead
                className="text-xs uppercase tracking-wider"
                style={{ color: "var(--text-tertiary)" }}
              >
                <tr style={{ borderBottom: "1px solid var(--border)" }}>
                  <th className="text-left px-5 py-3 font-medium">Participant</th>
                  <th className="text-left px-5 py-3 font-medium">Status</th>
                  <th className="text-left px-5 py-3 font-medium">Turns</th>
                  <th className="text-left px-5 py-3 font-medium">Rating</th>
                  <th className="text-left px-5 py-3 font-medium">Started</th>
                  <th className="px-5 py-3" />
                </tr>
              </thead>
              <tbody>
                {sessions.map((s) => (
                  <tr
                    key={s.id}
                    style={{ borderBottom: "1px solid var(--border)" }}
                  >
                    <td className="px-5 py-3">
                      <div style={{ color: "var(--text-primary)" }}>
                        {s.participant_name || "Anonymous"}
                      </div>
                      {s.participant_role && (
                        <div
                          className="text-xs mt-0.5"
                          style={{ color: "var(--text-tertiary)" }}
                        >
                          {s.participant_role}
                        </div>
                      )}
                    </td>
                    <td className="px-5 py-3">
                      <StatusBadge status={s.status} />
                    </td>
                    <td className="px-5 py-3" style={{ color: "var(--text-secondary)" }}>
                      <span className="inline-flex items-center gap-1.5">
                        <MessageSquare size={12} /> {s.message_count}
                      </span>
                    </td>
                    <td className="px-5 py-3" style={{ color: "var(--text-secondary)" }}>
                      {s.feedback_rating ? (
                        <span className="inline-flex items-center gap-1">
                          <Star size={12} fill="currentColor" /> {s.feedback_rating}
                        </span>
                      ) : (
                        <span style={{ color: "var(--text-tertiary)" }}>—</span>
                      )}
                    </td>
                    <td className="px-5 py-3" style={{ color: "var(--text-tertiary)" }}>
                      {new Date(s.created_at).toLocaleString(undefined, {
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </td>
                    <td className="px-5 py-3 text-right">
                      <Link
                        href={`/app/projects/${project.slug}/sessions/${s.id}`}
                        className="text-sm"
                        style={{ color: "var(--accent)" }}
                      >
                        Open →
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </main>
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

function EmptyState({ slug }: { slug: string }) {
  return (
    <div
      className="glass rounded-2xl p-10 text-center"
      style={{ color: "var(--text-secondary)" }}
    >
      <p className="text-base">No sessions yet.</p>
      <p className="text-sm mt-2" style={{ color: "var(--text-tertiary)" }}>
        Share your project's public link to start collecting responses.
      </p>
      <Link
        href={`/app/projects/${slug}`}
        className="inline-block mt-5 text-sm"
        style={{ color: "var(--accent)" }}
      >
        Back to project hub →
      </Link>
    </div>
  );
}
