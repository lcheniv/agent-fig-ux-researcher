import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import {
  ArrowLeft,
  Sparkles,
  Users,
  Mail,
  MessageSquare,
  Settings,
  Target,
  Layers,
} from "lucide-react";

import { auth } from "@/auth";
import { BackgroundLayer } from "@/components/orb";
import { Logo } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { getProjectServer, listSessionsServer, listContactsServer } from "@/lib/saas-server";
import PreviewDrawer from "./preview-drawer";
import ShareLink from "./share-link";

export const dynamic = "force-dynamic";

export default async function ProjectHubPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const session = await auth();
  if (!session?.user) redirect("/login");

  const { slug } = await params;
  let project;
  let sessionTotal = 0;
  let completedCount = 0;
  let contactTotal = 0;
  try {
    project = await getProjectServer(slug);
    // Best-effort counts — don't block the hub if any call fails.
    try {
      const [all, complete, contacts] = await Promise.all([
        listSessionsServer(slug, { limit: 1 }),
        listSessionsServer(slug, { limit: 1, status: "complete" }),
        listContactsServer(slug, { limit: 1 }),
      ]);
      sessionTotal = all.total;
      completedCount = complete.total;
      contactTotal = contacts.total;
    } catch {
      // leave at 0
    }
  } catch (e) {
    const msg = (e as Error).message;
    if (msg.includes("404")) notFound();
    throw e;
  }

  // Build the public participant URL — needs org_slug from the auth session
  // (it's stamped onto the Auth.js token at login time).
  const orgSlug =
    (session.user as unknown as { orgSlug?: string }).orgSlug ?? "";
  const publicBase =
    process.env.PUBLIC_WEB_URL?.replace(/\/$/, "") ||
    "http://localhost:3000";
  const shareUrl = orgSlug
    ? `${publicBase}/r/${orgSlug}/${project.slug}`
    : "";

  return (
    <div className="min-h-screen" style={{ color: "var(--text-primary)" }}>
      <BackgroundLayer />

      <header className="max-w-5xl mx-auto px-6 py-5 flex items-center justify-between">
        <Logo brand="Nanodwarf" tagline="UX Research" />
        <div className="flex items-center gap-2">
          <Link
            href="/app"
            className="text-sm inline-flex items-center gap-2"
            style={{ color: "var(--text-secondary)" }}
          >
            <ArrowLeft size={14} /> All projects
          </Link>
          <ThemeToggle />
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-6 pt-4 pb-16">
        {/* Title */}
        <div className="flex items-start justify-between flex-wrap gap-4 mb-8">
          <div>
            <div className="flex items-center gap-3 mb-2">
              <span
                className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full"
                style={{
                  background: project.status === "active" ? "var(--accent)" : "var(--chip-bg)",
                  color: project.status === "active" ? "white" : "var(--text-tertiary)",
                }}
              >
                {project.status}
              </span>
              <span
                className="text-xs"
                style={{ color: "var(--text-tertiary)" }}
              >
                Created {new Date(project.created_at).toLocaleDateString()}
              </span>
            </div>
            <h1
              className="text-3xl font-bold tracking-tight"
              style={{ color: "var(--text-primary)" }}
            >
              {project.name}
            </h1>
          </div>
          <div className="flex items-center gap-2">
            <PreviewDrawer slug={project.slug} introMessage={project.intro_message.replace("{agent_name}", project.agent_display_name)} />
            <Link
              href={`/app/projects/${project.slug}/configure`}
              className="px-4 py-2.5 rounded-xl text-sm font-medium glass inline-flex items-center gap-2"
              style={{ color: "var(--text-primary)" }}
            >
              <Settings size={14} /> Edit
            </Link>
          </div>
        </div>

        {/* Share link — the participant URL */}
        {shareUrl && <ShareLink url={shareUrl} />}

        {/* Stat strip */}
        <div className="grid sm:grid-cols-3 gap-3 mb-8">
          <Link href={`/app/projects/${project.slug}/sessions`}>
            <Stat
              label="Sessions"
              value={String(sessionTotal)}
              hint={
                sessionTotal === 0
                  ? "Share the link to start"
                  : `${completedCount} completed`
              }
              interactive
            />
          </Link>
          <Link href={`/app/projects/${project.slug}/contacts`}>
            <Stat
              label="Contacts"
              value={String(contactTotal)}
              hint={contactTotal === 0 ? "Upload to invite" : "Manage list"}
              interactive
            />
          </Link>
          <Stat label="Insights" value="0" hint="Generated after sessions" />
        </div>

        {/* Two-col layout: config summary + next steps */}
        <div className="grid lg:grid-cols-[1.4fr_1fr] gap-6">
          <section className="glass rounded-2xl p-6">
            <h2
              className="text-sm uppercase tracking-wider mb-4"
              style={{ color: "var(--text-tertiary)" }}
            >
              Configuration
            </h2>
            <div className="space-y-4 text-sm">
              <Field icon={<Sparkles size={14} />} label="Agent">
                {project.agent_display_name}
                {project.agent_purpose && (
                  <span style={{ color: "var(--text-tertiary)" }}> — {project.agent_purpose}</span>
                )}
              </Field>
              <Field icon={<Users size={14} />} label="Participant roles">
                {project.participant_roles.length === 0 ? (
                  <span style={{ color: "var(--text-tertiary)" }}>None set</span>
                ) : (
                  <div className="flex flex-wrap gap-1.5 mt-1">
                    {project.participant_roles.map((r) => (
                      <span
                        key={r}
                        className="text-xs px-2 py-0.5 rounded-full"
                        style={{ background: "var(--chip-bg)", color: "var(--text-primary)" }}
                      >
                        {r}
                      </span>
                    ))}
                  </div>
                )}
              </Field>
              <Field icon={<Target size={14} />} label="Research goals">
                <span className="whitespace-pre-line">{project.research_goals || "—"}</span>
              </Field>
              {project.audience_context && (
                <Field icon={<Layers size={14} />} label="Audience">
                  <span className="whitespace-pre-line">{project.audience_context}</span>
                </Field>
              )}
              <Field icon={<MessageSquare size={14} />} label="Intro message">
                <span className="whitespace-pre-line text-sm" style={{ color: "var(--text-secondary)" }}>
                  {project.intro_message.replace("{agent_name}", project.agent_display_name)}
                </span>
              </Field>
            </div>
          </section>

          <aside className="space-y-3">
            <NextStep
              num={1}
              icon={<Users size={16} />}
              title="Add contacts"
              body={
                contactTotal === 0
                  ? "Upload an Excel file, paste from a spreadsheet, or add people one at a time."
                  : `${contactTotal} ${contactTotal === 1 ? "contact" : "contacts"} added so far.`
              }
              cta={contactTotal === 0 ? "Add contacts" : "Manage contacts"}
              href={`/app/projects/${project.slug}/contacts`}
            />
            <NextStep
              num={2}
              icon={<Mail size={16} />}
              title="Send invites"
              body="Personalized email invites with a unique link per contact."
              cta="Send invites"
              href="#"
              disabled
              disabledHint="Available after contacts"
            />
            <NextStep
              num={3}
              icon={<Sparkles size={16} />}
              title="Review insights"
              body="Themes, quotes, and prioritized roadmap auto-generated from sessions."
              cta="View insights"
              href="#"
              disabled
              disabledHint="Available after first sessions"
            />
          </aside>
        </div>
      </main>
    </div>
  );
}

function Stat({
  label,
  value,
  hint,
  interactive,
}: {
  label: string;
  value: string;
  hint: string;
  interactive?: boolean;
}) {
  return (
    <div
      className={`glass rounded-2xl p-5 ${interactive ? "transition-transform hover:-translate-y-0.5 cursor-pointer" : ""}`}
    >
      <div
        className="text-xs uppercase tracking-wider mb-1.5"
        style={{ color: "var(--text-tertiary)" }}
      >
        {label}
      </div>
      <div
        className="text-3xl font-semibold leading-none mb-1"
        style={{ color: "var(--text-primary)" }}
      >
        {value}
      </div>
      <div className="text-xs" style={{ color: "var(--text-tertiary)" }}>
        {hint}
      </div>
    </div>
  );
}

function Field({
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
        className="flex items-center gap-2 text-xs uppercase tracking-wider mb-1"
        style={{ color: "var(--text-tertiary)" }}
      >
        {icon} {label}
      </div>
      <div style={{ color: "var(--text-primary)" }}>{children}</div>
    </div>
  );
}

function NextStep({
  num,
  icon,
  title,
  body,
  cta,
  href,
  disabled,
  disabledHint,
}: {
  num: number;
  icon: React.ReactNode;
  title: string;
  body: string;
  cta: string;
  href: string;
  disabled?: boolean;
  disabledHint?: string;
}) {
  const inner = (
    <div
      className={`glass rounded-2xl p-5 ${disabled ? "opacity-60" : "shimmer hover:-translate-y-0.5 transition-transform"}`}
    >
      <div className="flex items-start gap-3 mb-3">
        <div
          className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold flex-shrink-0"
          style={{ background: "var(--chip-bg)", color: "var(--text-secondary)" }}
        >
          {num}
        </div>
        <div className="flex-1">
          <div className="flex items-center gap-2 mb-0.5">
            <span style={{ color: "var(--accent)" }}>{icon}</span>
            <h3
              className="text-sm font-semibold"
              style={{ color: "var(--text-primary)" }}
            >
              {title}
            </h3>
          </div>
          <p className="text-xs leading-relaxed" style={{ color: "var(--text-secondary)" }}>
            {body}
          </p>
        </div>
      </div>
      <div
        className="text-xs ml-10"
        style={{ color: disabled ? "var(--text-tertiary)" : "var(--accent)" }}
      >
        {disabled ? disabledHint : `${cta} →`}
      </div>
    </div>
  );
  return disabled ? inner : <Link href={href}>{inner}</Link>;
}
