import Link from "next/link";
import { redirect } from "next/navigation";
import { Plus, FolderOpen, LogOut, ArrowRight } from "lucide-react";

import { auth, signOut } from "@/auth";
import { BackgroundLayer } from "@/components/orb";
import { Logo } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { VerifyEmailBanner } from "@/components/verify-email-banner";
import { listProjectsServer } from "@/lib/saas-server";

export const dynamic = "force-dynamic";

export default async function AppDashboardPage() {
  const session = await auth();
  if (!session?.user) {
    redirect("/login");
  }

  const orgName = session.user.orgName || "Your workspace";
  const planTier = session.user.planTier || "free";

  let projects: Awaited<ReturnType<typeof listProjectsServer>> = [];
  let loadError: string | null = null;
  try {
    projects = await listProjectsServer();
  } catch (e) {
    loadError = (e as Error).message;
  }

  return (
    <div className="min-h-screen" style={{ color: "var(--text-primary)" }}>
      <BackgroundLayer />

      <header className="max-w-5xl mx-auto px-6 py-5 flex items-center justify-between">
        <Logo brand="Nanodwarf" tagline="UX Research" />
        <div className="flex items-center gap-3">
          <span
            className="text-xs px-3 py-1 rounded-full"
            style={{ background: "var(--chip-bg)", color: "var(--text-secondary)" }}
          >
            {orgName} · {planTier}
          </span>
          <form
            action={async () => {
              "use server";
              await signOut({ redirectTo: "/login" });
            }}
          >
            <button
              type="submit"
              className="text-sm px-3 py-2 rounded-lg inline-flex items-center gap-2 transition-colors cursor-pointer hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-primary)] focus-visible:bg-[var(--bg-surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--glow-ring)]"
              style={{ color: "var(--text-secondary)" }}
              aria-label="Log out"
            >
              <LogOut size={14} /> Log out
            </button>
          </form>
          <ThemeToggle />
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-6 pt-8 pb-16">
        <div className="mb-8 flex items-end justify-between flex-wrap gap-3">
          <div>
            <h1
              className="text-3xl font-bold tracking-tight mb-2"
              style={{ color: "var(--text-primary)" }}
            >
              Welcome{session.user.name ? `, ${session.user.name}` : ""}.
            </h1>
            <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
              {projects.length === 0
                ? "Start a research project to begin running interviews."
                : `${projects.length} project${projects.length === 1 ? "" : "s"} in ${orgName}.`}
            </p>
          </div>
          {projects.length > 0 && (
            <Link
              href="/app/projects/new"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl font-medium glass-glow"
              style={{
                background: "var(--accent-grad)",
                color: "var(--text-on-accent, white)",
              }}
            >
              <Plus size={16} /> New project
            </Link>
          )}
        </div>

        {loadError && (
          <div
            className="rounded-xl px-4 py-3 text-sm mb-6"
            style={{ background: "var(--error-bg, #fee)", color: "var(--error, #c00)" }}
          >
            Could not load projects: {loadError}
          </div>
        )}

        {projects.length === 0 ? (
          <EmptyState />
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {projects.map((p) => (
              <ProjectCard key={p.id} project={p} />
            ))}
          </div>
        )}

        {session.user.emailVerified === false && (
          <VerifyEmailBanner email={session.user.email ?? ""} />
        )}
      </main>
    </div>
  );
}

function EmptyState() {
  return (
    <div
      className="glass rounded-2xl p-10 text-center"
      style={{ borderStyle: "dashed", border: "1px dashed var(--border)" }}
    >
      <div
        className="w-12 h-12 rounded-xl mx-auto flex items-center justify-center mb-4"
        style={{ background: "var(--chip-bg)", color: "var(--accent)" }}
      >
        <FolderOpen size={20} />
      </div>
      <h2
        className="text-lg font-semibold mb-2"
        style={{ color: "var(--text-primary)" }}
      >
        No research projects yet
      </h2>
      <p
        className="text-sm max-w-md mx-auto mb-5"
        style={{ color: "var(--text-secondary)" }}
      >
        A project holds your audience definition, contact list, and the
        interviews your AI researcher conducts. Define one to get started.
      </p>
      <Link
        href="/app/projects/new"
        className="inline-flex items-center gap-2 px-5 py-3 rounded-xl font-medium glass-glow"
        style={{
          background: "var(--accent-grad)",
          color: "var(--text-on-accent, white)",
        }}
      >
        <Plus size={16} /> Create your first project
      </Link>
      <p
        className="text-xs mt-4"
        style={{ color: "var(--text-tertiary)" }}
      >
        Project setup takes 2 minutes. You'll define audience, goals,
        and the intro message before uploading any contacts.
      </p>
    </div>
  );
}

function ProjectCard({
  project,
}: {
  project: { name: string; slug: string; status: string; participant_roles: string[]; research_goals: string; updated_at: string };
}) {
  return (
    <Link
      href={`/app/projects/${project.slug}`}
      className="glass rounded-2xl p-5 shimmer block transition-transform hover:-translate-y-0.5"
    >
      <div className="flex items-start justify-between mb-3">
        <h3
          className="text-base font-semibold leading-tight"
          style={{ color: "var(--text-primary)" }}
        >
          {project.name}
        </h3>
        <span
          className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full whitespace-nowrap"
          style={{
            background: project.status === "active" ? "var(--accent)" : "var(--chip-bg)",
            color: project.status === "active" ? "white" : "var(--text-tertiary)",
          }}
        >
          {project.status}
        </span>
      </div>
      <p
        className="text-sm line-clamp-2 mb-4"
        style={{ color: "var(--text-secondary)" }}
      >
        {project.research_goals || "No research goals yet."}
      </p>
      <div className="flex items-center justify-between">
        <div className="flex flex-wrap gap-1">
          {project.participant_roles.slice(0, 2).map((r) => (
            <span
              key={r}
              className="text-[10px] px-2 py-0.5 rounded-full"
              style={{ background: "var(--chip-bg)", color: "var(--text-secondary)" }}
            >
              {r}
            </span>
          ))}
          {project.participant_roles.length > 2 && (
            <span
              className="text-[10px] px-2 py-0.5 rounded-full"
              style={{ background: "var(--chip-bg)", color: "var(--text-secondary)" }}
            >
              +{project.participant_roles.length - 2}
            </span>
          )}
        </div>
        <ArrowRight size={14} style={{ color: "var(--accent)" }} />
      </div>
    </Link>
  );
}
