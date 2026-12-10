"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, MessageSquare, RotateCcw, Send, Sparkles, X } from "lucide-react";

import { saasApi, type PreviewMessage } from "@/lib/saas-api";

type Props = {
  slug: string;
  introMessage: string;
};

export default function PreviewDrawer({ slug, introMessage }: Props) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<PreviewMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);

  // Seed with the intro the moment the drawer opens
  useEffect(() => {
    if (open && messages.length === 0) {
      setMessages([{ role: "assistant", content: introMessage }]);
    }
  }, [open, messages.length, introMessage]);

  // Auto-scroll to bottom on new messages
  useEffect(() => {
    scrollerRef.current?.scrollTo({ top: scrollerRef.current.scrollHeight, behavior: "smooth" });
  }, [messages]);

  async function send() {
    const text = draft.trim();
    if (!text || loading) return;
    setError(null);
    const next: PreviewMessage[] = [...messages, { role: "user", content: text }];
    setMessages(next);
    setDraft("");
    setLoading(true);
    try {
      const res = await saasApi.previewProject(slug, { messages: next });
      setMessages([...next, { role: "assistant", content: res.message }]);
    } catch (e) {
      setError((e as Error).message);
      setMessages(messages); // roll back the user turn so they can retry
    } finally {
      setLoading(false);
    }
  }

  function reset() {
    setMessages([{ role: "assistant", content: introMessage }]);
    setDraft("");
    setError(null);
  }

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="px-4 py-2.5 rounded-xl text-sm font-medium glass-glow inline-flex items-center gap-2"
        style={{ background: "var(--accent-grad)", color: "var(--text-on-accent, white)" }}
      >
        <Sparkles size={14} /> Preview interview
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex justify-end"
          role="dialog"
          aria-label="Preview interview"
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpen(false);
          }}
          style={{ background: "rgba(0,0,0,0.45)" }}
        >
          <aside
            className="h-full w-full sm:max-w-lg flex flex-col"
            style={{ background: "var(--bg-base)", color: "var(--text-primary)" }}
          >
            <header
              className="px-5 py-4 flex items-center justify-between border-b"
              style={{ borderColor: "var(--border)" }}
            >
              <div>
                <div
                  className="text-xs uppercase tracking-wider"
                  style={{ color: "var(--text-tertiary)" }}
                >
                  Preview mode
                </div>
                <div
                  className="text-sm font-semibold"
                  style={{ color: "var(--text-primary)" }}
                >
                  Talk to your AI researcher
                </div>
              </div>
              <button
                onClick={() => setOpen(false)}
                className="p-2 rounded-lg hover:bg-white/5"
                style={{ color: "var(--text-secondary)" }}
                aria-label="Close preview"
              >
                <X size={18} />
              </button>
            </header>

            <div
              ref={scrollerRef}
              className="flex-1 overflow-y-auto px-5 py-4 space-y-3"
            >
              {messages.map((m, i) => (
                <Bubble key={i} role={m.role} text={m.content} />
              ))}
              {loading && (
                <div className="flex items-center gap-2 text-sm" style={{ color: "var(--text-tertiary)" }}>
                  <Loader2 size={14} className="animate-spin" /> Thinking…
                </div>
              )}
              {error && (
                <div
                  className="rounded-lg px-3 py-2 text-sm"
                  style={{ background: "var(--error-bg, #fee)", color: "var(--error, #c00)" }}
                >
                  {error}
                </div>
              )}
              {messages.length <= 1 && (
                <div
                  className="rounded-lg px-3 py-2 text-xs mt-3 inline-flex items-center gap-2"
                  style={{ background: "var(--chip-bg)", color: "var(--text-secondary)" }}
                >
                  <MessageSquare size={12} /> Pretend you're a participant. Nothing is saved.
                </div>
              )}
            </div>

            <footer className="border-t p-4" style={{ borderColor: "var(--border)" }}>
              <div className="flex items-end gap-2">
                <textarea
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      send();
                    }
                  }}
                  rows={2}
                  placeholder="Reply as a participant…"
                  className="flex-1 px-3 py-2 rounded-xl outline-none resize-none text-sm focus:outline-none focus-visible:outline-none"
                  style={{
                    background: "var(--bg-surface)",
                    border: "1px solid var(--border)",
                    color: "var(--text-primary)",
                  }}
                />
                <button
                  onClick={send}
                  disabled={loading || !draft.trim()}
                  className="p-3 rounded-xl disabled:opacity-40"
                  style={{
                    background: "var(--accent-grad)",
                    color: "var(--text-on-accent, white)",
                  }}
                  aria-label="Send"
                >
                  <Send size={16} />
                </button>
              </div>
              <button
                onClick={reset}
                className="mt-3 text-xs inline-flex items-center gap-1.5"
                style={{ color: "var(--text-tertiary)" }}
              >
                <RotateCcw size={12} /> Reset conversation
              </button>
            </footer>
          </aside>
        </div>
      )}
    </>
  );
}

function Bubble({ role, text }: { role: "assistant" | "user"; text: string }) {
  const isAssistant = role === "assistant";
  return (
    <div className={isAssistant ? "flex justify-start" : "flex justify-end"}>
      <div
        className="max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-line"
        style={{
          background: isAssistant ? "var(--bg-surface)" : "var(--accent)",
          color: isAssistant ? "var(--text-primary)" : "white",
          border: isAssistant ? "1px solid var(--border)" : "none",
        }}
      >
        {text}
      </div>
    </div>
  );
}
