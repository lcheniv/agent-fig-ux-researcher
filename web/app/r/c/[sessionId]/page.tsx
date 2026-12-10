"use client";

/**
 * Public participant chat — the conversation surface.
 *
 * URL: /r/c/{sessionId}
 *
 * Mount: resume the session via GET /api/saas/r/sessions/{id}, which returns
 *   project metadata + the full message history. Lets the participant close
 *   their tab and come back without losing place.
 *
 * Send: POST /api/saas/r/sessions/{id}/message — server returns SSE.
 *   We append chunks into a "streaming message" buffer for a natural typing
 *   feel, then commit the full text to the messages list on the `done` event.
 *
 * Close: when the backend signals `should_close`, the participant gets
 *   "Keep sharing" vs "Submit". Submit opens the feedback form. The actual
 *   call to /complete only fires after they confirm (so they can back out).
 *
 * Deliberately leaner than the single-tenant chat at web/app/interview/
 *   — no referrals, no insight cards, no document upload. Phase 3 is the
 *   minimum viable runtime; richer flows can be added per-project later.
 */

import { useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { ArrowUp, Loader2, Mic, MessageSquare } from "lucide-react";

import { BackgroundLayer } from "@/components/orb";
import { Logo } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { VoiceMode } from "@/components/voice-mode";

type Message = { role: "assistant" | "user"; content: string };

type ResumeData = {
  session_id: string;
  project_slug: string;
  org_slug: string;
  project_name: string;
  agent_display_name: string;
  status: string;
  language: string;
  messages: Array<Message & { created_at: string }>;
  brand_logo_url: string | null;
  brand_accent_hex: string | null;
};

type DoneEvent = {
  type: "done";
  should_close: boolean;
  question_number: number;
  options: string[];
  session_id: string;
};

type ChunkEvent = { type: "chunk"; content: string };

export default function ParticipantChatPage() {
  const { sessionId } = useParams<{ sessionId: string }>();

  const [resume, setResume] = useState<ResumeData | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [streaming, setStreaming] = useState<string>("");
  const [options, setOptions] = useState<string[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [closeOffered, setCloseOffered] = useState(false);
  const [showFeedback, setShowFeedback] = useState(false);
  const [rating, setRating] = useState<number>(0);
  const [feedbackText, setFeedbackText] = useState("");
  const [completed, setCompleted] = useState(false);

  const [voiceMode, setVoiceMode] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetch(`/api/saas/r/sessions/${sessionId}`)
      .then(async (r) => {
        if (r.status === 404) throw new Error("This conversation doesn't exist.");
        if (r.status === 410) throw new Error("This conversation has expired.");
        if (!r.ok) throw new Error(`Could not load (${r.status})`);
        return r.json() as Promise<ResumeData>;
      })
      .then((d) => {
        setResume(d);
        setMessages(d.messages.map(({ role, content }) => ({ role, content })));
        if (d.status === "complete") setCompleted(true);
      })
      .catch((e) => setError(e.message || "Could not load this conversation."));
  }, [sessionId]);

  useEffect(() => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [messages, streaming]);

  async function send(text: string) {
    if (!resume || sending || !text.trim()) return;
    setSending(true);
    setError(null);
    setOptions([]);
    setCloseOffered(false);
    setStreaming("");

    // Optimistically append the user message so they see it instantly.
    setMessages((m) => [...m, { role: "user", content: text }]);
    setInput("");

    let buf = "";
    let lastDone: DoneEvent | null = null;
    try {
      const resp = await fetch(`/api/saas/r/sessions/${sessionId}/message`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          session_id: sessionId,
          content: text,
          language: resume.language,
        }),
      });
      if (!resp.ok || !resp.body) {
        const reason = resp.statusText || `error ${resp.status}`;
        throw new Error(reason);
      }
      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let leftover = "";
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        const text = leftover + decoder.decode(value, { stream: true });
        const lines = text.split("\n\n");
        leftover = lines.pop() || "";
        for (const block of lines) {
          const dataLine = block.split("\n").find((l) => l.startsWith("data: "));
          if (!dataLine) continue;
          const payload = JSON.parse(dataLine.slice(6));
          if (payload.type === "chunk") {
            buf += (payload as ChunkEvent).content;
            setStreaming(buf);
          } else if (payload.type === "done") {
            lastDone = payload as DoneEvent;
          }
        }
      }
    } catch (e) {
      setError((e as Error).message);
      // Rollback the optimistic user message so retry doesn't double-record.
      setMessages((m) => m.slice(0, -1));
      setSending(false);
      return;
    }

    // Commit the streamed text into the message list.
    setMessages((m) => [...m, { role: "assistant", content: buf }]);
    setStreaming("");
    if (lastDone) {
      setOptions(lastDone.options || []);
      if (lastDone.should_close) setCloseOffered(true);
    }
    setSending(false);
  }

  async function submitAndComplete() {
    if (!resume) return;
    try {
      await fetch(`/api/saas/r/sessions/${sessionId}/complete`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          session_id: sessionId,
          rating: rating || null,
          feedback_text: feedbackText || null,
        }),
      });
      setCompleted(true);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  if (error && !resume) {
    return (
      <CenteredMessage title="Hmm." subtitle={error} />
    );
  }
  if (!resume) {
    return <CenteredMessage subtitle="Loading…" />;
  }
  if (completed) {
    return (
      <CenteredMessage
        title="Thanks for talking with me."
        subtitle={`What you shared lands directly with the team building this. Real conversations like ours, not surveys, are what actually change products. Your voice will shape what comes next.`}
      />
    );
  }

  // Brand override — when the project has a custom logo/accent, replace the
  // Nanodwarf brand chrome with the customer's so participants see their app,
  // not ours.
  const accent = resume.brand_accent_hex || "var(--accent)";

  return (
    <div
      className="min-h-screen flex flex-col"
      style={{ color: "var(--text-primary)", ["--accent" as never]: accent }}
    >
      <BackgroundLayer />

      <header className="max-w-3xl mx-auto w-full px-6 py-5 flex items-center justify-between">
        {resume.brand_logo_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={resume.brand_logo_url} alt="" className="h-8 w-auto" />
        ) : (
          <Logo brand="Nanodwarf" tagline="UX Research" />
        )}
        <div className="flex items-center gap-3">
          <span
            className="text-xs uppercase tracking-[0.2em] hidden sm:inline"
            style={{ color: "var(--text-tertiary)" }}
          >
            {resume.project_name}
          </span>
          <button
            type="button"
            onClick={() => setVoiceMode((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg transition-colors cursor-pointer hover:bg-[var(--bg-surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--glow-ring)]"
            style={{
              color: voiceMode ? "var(--accent)" : "var(--text-secondary)",
              border: `1px solid ${voiceMode ? "var(--accent)" : "var(--border)"}`,
            }}
            aria-pressed={voiceMode}
            aria-label={voiceMode ? "Switch to typing" : "Switch to voice"}
          >
            {voiceMode
              ? <><MessageSquare size={13} /> <span className="hidden sm:inline">Type</span></>
              : <><Mic size={13} /> <span className="hidden sm:inline">Voice</span></>
            }
          </button>
          <ThemeToggle />
        </div>
      </header>

      <main
        ref={scrollRef}
        className="flex-1 overflow-y-auto max-w-3xl mx-auto w-full px-6 pb-6"
      >
        <div className="space-y-5 py-6">
          {messages.map((m, i) => (
            <Bubble key={i} role={m.role} content={m.content} />
          ))}
          {streaming && <Bubble role="assistant" content={streaming} />}
          {voiceMode && (
            <VoiceMode
              sessionId={sessionId}
              accent={accent}
              onTranscript={(m) => setMessages((prev) => [...prev, m])}
              onClose={() => setVoiceMode(false)}
            />
          )}
        </div>
      </main>

      <div
        className="border-t"
        style={{
          borderColor: "var(--border)",
          display: voiceMode ? "none" : "block",
        }}
      >
        <div className="max-w-3xl mx-auto w-full px-6 py-4">
          {error && (
            <p className="text-sm mb-3" style={{ color: "#ef4444" }}>
              {error}
            </p>
          )}

          {options.length > 0 && !closeOffered && !showFeedback && (
            <div className="flex flex-wrap gap-2 mb-3">
              {options.map((opt) => (
                <button
                  key={opt}
                  onClick={() => send(opt)}
                  disabled={sending}
                  className="px-3 py-1.5 text-sm rounded-full border transition-colors hover:bg-white/5"
                  style={{ borderColor: "var(--border)", color: "var(--text-secondary)" }}
                >
                  {opt}
                </button>
              ))}
            </div>
          )}

          {closeOffered && !showFeedback ? (
            <div className="flex gap-3 items-center">
              <button
                onClick={() => {
                  setCloseOffered(false);
                  void send("I have more to share.");
                }}
                className="text-sm px-4 py-2 rounded-lg transition-colors hover:bg-white/5"
                style={{ color: "var(--text-secondary)", borderColor: "var(--border)" }}
              >
                Keep sharing
              </button>
              <button
                onClick={() => setShowFeedback(true)}
                className="text-sm px-4 py-2 rounded-lg font-medium text-white"
                style={{ background: "var(--accent)" }}
              >
                Submit
              </button>
            </div>
          ) : showFeedback ? (
            <div className="space-y-3">
              <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
                One quick thing. How did this feel?
              </p>
              <div className="flex items-center gap-2">
                {[1, 2, 3, 4, 5].map((n) => {
                  const filled = rating >= n;
                  const picked = rating === n;
                  return (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setRating(n)}
                      aria-label={`Rate ${n} out of 5`}
                      aria-pressed={filled}
                      className="w-11 h-11 rounded-full text-sm font-semibold border-2 transition-all active:scale-95"
                      style={{
                        borderColor: filled ? "var(--accent)" : "var(--border)",
                        background: filled ? "var(--accent)" : "var(--bg-surface)",
                        color: filled ? "#ffffff" : "var(--text-secondary)",
                        transform: picked ? "scale(1.08)" : "scale(1)",
                        boxShadow: picked
                          ? "0 0 0 3px var(--bg-base), 0 0 0 5px var(--accent), 0 6px 16px var(--glow)"
                          : "none",
                      }}
                    >
                      {n}
                    </button>
                  );
                })}
                {rating > 0 && (
                  <span
                    className="ml-2 text-sm font-medium"
                    style={{ color: "var(--text-primary)" }}
                  >
                    {rating}/5
                  </span>
                )}
              </div>
              <textarea
                value={feedbackText}
                onChange={(e) => setFeedbackText(e.target.value)}
                placeholder="Anything else you'd like to share with the team? (optional)"
                rows={2}
                className="w-full px-3 py-2 rounded-lg bg-transparent border resize-none focus:outline-none focus-visible:outline-none"
                style={{ borderColor: "var(--border)", color: "var(--text-primary)" }}
              />
              <button
                onClick={submitAndComplete}
                className="text-sm px-4 py-2 rounded-lg font-medium text-white"
                style={{ background: "var(--accent)" }}
              >
                Done
              </button>
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void send(input);
              }}
              className="flex gap-2 items-end"
            >
              <textarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void send(input);
                  }
                }}
                placeholder="Type your response…"
                rows={1}
                disabled={sending}
                className="flex-1 px-4 py-3 rounded-2xl bg-transparent border resize-none focus:outline-none focus-visible:outline-none disabled:opacity-50"
                style={{
                  borderColor: "var(--border)",
                  color: "var(--text-primary)",
                  minHeight: "48px",
                  maxHeight: "200px",
                }}
              />
              <button
                type="button"
                onClick={() => setVoiceMode(true)}
                disabled={sending}
                className="w-12 h-12 rounded-full flex items-center justify-center transition-all cursor-pointer disabled:opacity-40 hover:scale-105 active:scale-95"
                style={{
                  background: "var(--bg-surface)",
                  border: "1px solid var(--border)",
                  color: "var(--accent)",
                }}
                aria-label="Switch to voice mode"
                title="Talk hands-free"
              >
                <Mic className="w-5 h-5" />
              </button>
              <button
                type="submit"
                disabled={sending || !input.trim()}
                className="w-12 h-12 rounded-full flex items-center justify-center text-white disabled:opacity-40 transition-transform hover:scale-105 active:scale-95"
                style={{ background: "var(--accent)" }}
                aria-label="Send"
              >
                {sending ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  <ArrowUp className="w-5 h-5" />
                )}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

function Bubble({ role, content }: { role: "assistant" | "user"; content: string }) {
  const isUser = role === "user";
  return (
    <div className={isUser ? "flex justify-end" : "flex justify-start"}>
      <div
        className="max-w-[80%] px-4 py-3 rounded-2xl text-[15px] leading-relaxed whitespace-pre-wrap"
        style={
          isUser
            ? { background: "var(--accent)", color: "#fff" }
            : { background: "var(--bg-surface)", color: "var(--text-primary)" }
        }
      >
        {content}
      </div>
    </div>
  );
}

function CenteredMessage({ title, subtitle }: { title?: string; subtitle?: string }) {
  return (
    <div
      className="min-h-screen flex items-center justify-center px-6"
      style={{ color: "var(--text-primary)" }}
    >
      <BackgroundLayer />
      <div className="max-w-md text-center space-y-3">
        {title && <h1 className="text-3xl font-semibold">{title}</h1>}
        {subtitle && (
          <p style={{ color: "var(--text-secondary)" }}>{subtitle}</p>
        )}
      </div>
    </div>
  );
}
