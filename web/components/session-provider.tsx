"use client";

import { SessionProvider } from "next-auth/react";
import { PostHogIdentify } from "./posthog-identify";

export default function ClientSessionProvider({ children }: { children: React.ReactNode }) {
  return (
    <SessionProvider>
      <PostHogIdentify />
      {children}
    </SessionProvider>
  );
}
