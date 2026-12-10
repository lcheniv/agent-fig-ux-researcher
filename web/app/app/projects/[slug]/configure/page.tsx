import { notFound, redirect } from "next/navigation";

import { auth } from "@/auth";
import { getProjectServer } from "@/lib/saas-server";
import ConfigureForm from "./form";

export const dynamic = "force-dynamic";

export default async function ConfigurePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const session = await auth();
  if (!session?.user) redirect("/login");

  const { slug } = await params;
  let project;
  try {
    project = await getProjectServer(slug);
  } catch (e) {
    if ((e as Error).message.includes("404")) notFound();
    throw e;
  }

  return <ConfigureForm project={project} />;
}
