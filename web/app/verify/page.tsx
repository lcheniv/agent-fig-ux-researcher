"use client";

import { useEffect, useState, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { signIn } from "next-auth/react";
import { Loader2, AlertCircle } from "lucide-react";

import { BackgroundLayer, HeroOrb } from "@/components/orb";

type VerifyState = "loading" | "ok" | "error";

function VerifyInner() {
  const router = useRouter();
  const params = useSearchParams();
  const token = params.get("token");
  const purpose = params.get("purpose") || "verify_email";

  const [state, setState] = useState<VerifyState>("loading");
  const [message, setMessage] = useState<string>("Checking your link…");

  useEffect(() => {
    if (!token) {
      setState("error");
      setMessage("Missing token");
      return;
    }
    (async () => {
      try {
        // Both magic_link and verify_email go through the credentials provider
        // so the Auth.js session cookie is established before we redirect.
        // This works even when the user clicks the email on a device/browser
        // that wasn't signed in — the verify response carries a full session.
        const mode = purpose === "magic_link" ? "magic" : "verify_email";
        const result = await signIn("credentials", {
          mode,
          token,
          redirect: false,
        });
        if (result?.error) throw new Error("Link expired or already used");
        setState("ok");
        setMessage(
          purpose === "verify_email"
            ? "Email confirmed. Redirecting…"
            : "Signed in. Redirecting…",
        );
        setTimeout(() => router.push("/app"), 800);
      } catch (e) {
        setState("error");
        setMessage((e as Error).message);
      }
    })();
  }, [token, purpose, router]);

  return (
    <div className="min-h-screen flex flex-col items-center justify-center px-6" style={{ color: "var(--text-primary)" }}>
      <BackgroundLayer />
      <div className="text-center max-w-sm">
        <HeroOrb size={96} />
        {state === "loading" && (
          <div className="inline-flex items-center gap-2 text-sm" style={{ color: "var(--text-secondary)" }}>
            <Loader2 size={16} className="animate-spin" /> {message}
          </div>
        )}
        {state === "ok" && (
          <div className="text-sm" style={{ color: "var(--text-secondary)" }}>
            {message}
          </div>
        )}
        {state === "error" && (
          <div className="inline-flex items-center gap-2 text-sm" style={{ color: "var(--error, #c00)" }}>
            <AlertCircle size={16} /> {message}
          </div>
        )}
      </div>
    </div>
  );
}

export default function VerifyPage() {
  return (
    <Suspense fallback={null}>
      <VerifyInner />
    </Suspense>
  );
}
