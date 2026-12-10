"use client";

// Bridges Auth.js sessions into PostHog. When a user signs in, identify them
// with their backend user id and attach the email/name/org. When they sign
// out, reset PostHog so subsequent events go to a fresh anonymous distinct_id.
import { useEffect } from "react";
import { useSession } from "next-auth/react";
import posthog from "posthog-js";

export function PostHogIdentify() {
  const { data: session, status } = useSession();

  useEffect(() => {
    if (!process.env.NEXT_PUBLIC_POSTHOG_KEY) return;
    if (status === "loading") return;

    if (session?.user?.id) {
      posthog.identify(session.user.id, {
        email: session.user.email ?? undefined,
        name: session.user.name ?? undefined,
        org_slug: session.user.orgSlug,
        org_name: session.user.orgName,
        plan_tier: session.user.planTier,
      });
    } else {
      posthog.reset();
    }
  }, [session, status]);

  return null;
}
