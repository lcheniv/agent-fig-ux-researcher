"use client";

/**
 * Share-link widget — the public URL participants get.
 *
 * Lives as its own client component so the project hub can stay a server
 * component (faster first paint, no auth round-trip on mount). The hub
 * passes the fully-constructed URL down so this widget only owns the
 * copy-to-clipboard UX.
 */

import { useState } from "react";
import { Check, Copy, ExternalLink } from "lucide-react";

export default function ShareLink({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Older browsers — fall back to selecting the text input
      const input = document.getElementById("share-link-input") as HTMLInputElement | null;
      if (input) {
        input.select();
        document.execCommand("copy");
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }
    }
  }

  return (
    <div className="glass rounded-2xl p-4 mb-6">
      <div className="flex items-center justify-between mb-2">
        <span
          className="text-xs uppercase tracking-wider"
          style={{ color: "var(--text-tertiary)" }}
        >
          Public link
        </span>
        <a
          href={url}
          target="_blank"
          rel="noreferrer"
          className="text-xs inline-flex items-center gap-1"
          style={{ color: "var(--accent)" }}
        >
          Open <ExternalLink size={11} />
        </a>
      </div>
      <div className="flex items-center gap-2">
        <input
          id="share-link-input"
          readOnly
          value={url}
          className="flex-1 bg-transparent text-sm font-mono px-3 py-2 rounded-lg border focus:outline-none"
          style={{
            borderColor: "var(--border)",
            color: "var(--text-primary)",
          }}
          onClick={(e) => (e.target as HTMLInputElement).select()}
        />
        <button
          onClick={copy}
          className="px-3 py-2 rounded-lg text-sm font-medium inline-flex items-center gap-2 transition-colors"
          style={{
            background: copied ? "var(--accent)" : "var(--chip-bg)",
            color: copied ? "#fff" : "var(--text-primary)",
          }}
        >
          {copied ? <Check size={14} /> : <Copy size={14} />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
    </div>
  );
}
