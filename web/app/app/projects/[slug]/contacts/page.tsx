import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, Users } from "lucide-react";

import { auth } from "@/auth";
import { BackgroundLayer } from "@/components/orb";
import { Logo } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { getProjectServer, listContactsServer } from "@/lib/saas-server";
import ContactsPanel from "./contacts-panel";

export const dynamic = "force-dynamic";

export default async function ContactsPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const session = await auth();
  if (!session?.user) redirect("/login");

  const { slug } = await params;

  let project;
  let initial;
  try {
    project = await getProjectServer(slug);
    initial = await listContactsServer(slug, { limit: 200 });
  } catch (e) {
    const msg = (e as Error).message;
    if (msg.includes("404")) notFound();
    throw e;
  }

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
            <ArrowLeft size={14} /> Back to project
          </Link>
          <ThemeToggle />
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-6 pt-4 pb-16">
        <div className="mb-6">
          <div
            className="text-xs uppercase tracking-wider mb-2"
            style={{ color: "var(--text-tertiary)" }}
          >
            {project.name}
          </div>
          <h1
            className="text-3xl font-bold tracking-tight flex items-center gap-3"
            style={{ color: "var(--text-primary)" }}
          >
            <Users size={26} /> Contacts
          </h1>
          <p
            className="text-sm mt-2 max-w-xl"
            style={{ color: "var(--text-secondary)" }}
          >
            People you&apos;ll invite to interview. Add them one at a time, paste
            from a spreadsheet, or upload a CSV/Excel file. We never share contact
            data outside your project.
          </p>
        </div>

        <ContactsPanel slug={project.slug} initial={initial} />
      </main>
    </div>
  );
}
