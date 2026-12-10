"use client";

/**
 * Auto-playing Nanodwarf conversation, scripted to feel like a real session.
 * Each message types in word-by-word at a realistic cadence so visitors can
 * SEE what the product does without signing up. Cycles through a handful of
 * curated topics, and visitors can type or pick their own topic to reframe
 * the interview around it — showing Nano adapts to whatever you're trying
 * to learn about, not just one fixed scenario.
 *
 * Pure setState + setTimeout; no animation library or external deps. The
 * IntersectionObserver pauses the loop when offscreen so we don't burn
 * cycles on something nobody's looking at.
 */

import { useEffect, useRef, useState } from "react";

type Role = "assistant" | "user";
type Message = { role: Role; content: string };
type Topic = { slug: string; label: string; script: Message[] };

const OPENING =
  "Hi! I'm Nano, here to learn about how your team works. It takes about 10 minutes. To start, what's your role?";

const TOPICS: Topic[] = [
  {
    slug: "onboarding",
    label: "Trial-to-paid conversion",
    script: [
      { role: "assistant", content: OPENING },
      {
        role: "user",
        content: "I'm a PM at a mid-size project management SaaS company.",
      },
      {
        role: "assistant",
        content:
          "Got it. What's the part of your day right now that frustrates you most?",
      },
      {
        role: "user",
        content:
          "Honestly, figuring out why trial users churn before they ever invite a teammate.",
      },
      {
        role: "assistant",
        content: "Can you walk me through the last time that tripped you up?",
      },
      {
        role: "user",
        content:
          "Last week. A cohort of 200 signups converted at half our usual rate, and I spent two days stitching together Mixpanel, Stripe, and Intercom just to find where they dropped off.",
      },
      {
        role: "assistant",
        content:
          "How long did that take? And how often does this happen in a typical week?",
      },
    ],
  },
  {
    slug: "support",
    label: "Support ticket spikes",
    script: [
      { role: "assistant", content: OPENING },
      {
        role: "user",
        content: "I lead support at a mid-size fintech app.",
      },
      {
        role: "assistant",
        content:
          "Got it. What's the part of your day right now that frustrates you most?",
      },
      {
        role: "user",
        content: "Ticket volume spikes we can't predict. We're always reacting.",
      },
      {
        role: "assistant",
        content: "Can you walk me through the last time that tripped you up?",
      },
      {
        role: "user",
        content:
          "Last Friday. A pricing page bug caused 40 tickets in an hour and we had zero heads-up, because nothing alerts us when volume jumps like that.",
      },
      {
        role: "assistant",
        content:
          "How long did that take to catch? And how often does this happen in a typical week?",
      },
    ],
  },
  {
    slug: "adoption",
    label: "Feature adoption",
    script: [
      { role: "assistant", content: OPENING },
      {
        role: "user",
        content: "I'm a product marketer at a mid-size dev-tools company.",
      },
      {
        role: "assistant",
        content:
          "Got it. What's the part of your day right now that frustrates you most?",
      },
      {
        role: "user",
        content:
          "Knowing whether anyone actually uses a feature after we launch it.",
      },
      {
        role: "assistant",
        content: "Can you walk me through the last time that tripped you up?",
      },
      {
        role: "user",
        content:
          "Two months after we shipped a rate-limit dashboard, I still couldn't tell you if 10 people or 1,000 had opened it. I had to ask an engineer to run a query.",
      },
      {
        role: "assistant",
        content:
          "How long did that take? And how often do you find yourself needing that kind of answer?",
      },
    ],
  },
  {
    slug: "pricing",
    label: "Pricing confusion",
    script: [
      { role: "assistant", content: OPENING },
      {
        role: "user",
        content: "I run growth at a mid-size e-commerce platform.",
      },
      {
        role: "assistant",
        content:
          "Got it. What's the part of your day right now that frustrates you most?",
      },
      {
        role: "user",
        content: "Prospects who ghost right after they see our pricing page.",
      },
      {
        role: "assistant",
        content: "Can you walk me through the last time that tripped you up?",
      },
      {
        role: "user",
        content:
          "A demo call last Tuesday. The account went quiet for a week after I sent the quote, and I still don't know if it was the number or how it was presented.",
      },
      {
        role: "assistant",
        content:
          "How long did that take to notice? And how often does this happen in a typical week?",
      },
    ],
  },
];

function buildCustomScript(rawTopic: string): Message[] {
  const topic = rawTopic.trim().replace(/\s+/g, " ");
  const lower = topic.charAt(0).toLowerCase() + topic.slice(1);
  return [
    {
      role: "assistant",
      content: `Hi! I'm Nano. I hear you want to dig into ${lower}, let's do it. It takes about 10 minutes. To start, what's your role?`,
    },
    { role: "user", content: `I deal with ${lower} pretty much every week.` },
    {
      role: "assistant",
      content: "Got it. What's the part of that right now that frustrates you most?",
    },
    {
      role: "user",
      content:
        "Mostly that I don't have a clean way to explain it. That's honestly why I'm here.",
    },
    {
      role: "assistant",
      content: "That's exactly what this is for. Walk me through the last time it came up.",
    },
    { role: "user", content: "Just last week, actually. It's fresh." },
    { role: "assistant", content: "Good, let's start there. What happened first?" },
  ];
}

function matchTopic(rawTopic: string): Topic | null {
  const q = rawTopic.trim().toLowerCase();
  if (!q) return null;
  return (
    TOPICS.find(
      (t) => t.label.toLowerCase() === q || t.label.toLowerCase().includes(q) || q.includes(t.slug)
    ) ?? null
  );
}

const TYPING_MS_PER_WORD = 38;
const ASSISTANT_TYPING_JITTER_MS = 22;
const THINK_BEFORE_MS = 750;
const PAUSE_AFTER_MS = 1100;
const LOOP_RESET_MS = 3200;
const MAX_TOPIC_LEN = 60;

export function ChatDemo() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [streaming, setStreaming] = useState<Message | null>(null);
  const [typing, setTyping] = useState<Role | null>(null);
  const [visible, setVisible] = useState(false);
  const [activeLabel, setActiveLabel] = useState(TOPICS[0].label);
  const [topicInput, setTopicInput] = useState("");
  const [resetSignal, setResetSignal] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const topicIndexRef = useRef(0);
  const pendingRef = useRef<{ label: string; script: Message[] } | null>(null);

  function loadTopic(label: string, script: Message[]) {
    pendingRef.current = { label, script };
    setResetSignal((n) => n + 1);
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const raw = topicInput.trim().slice(0, MAX_TOPIC_LEN);
    if (!raw) return;
    const known = matchTopic(raw);
    loadTopic(known ? known.label : raw, known ? known.script : buildCustomScript(raw));
    setTopicInput("");
  }

  // Only run the loop when the demo is on-screen.
  useEffect(() => {
    if (!rootRef.current) return;
    const io = new IntersectionObserver(
      ([entry]) => setVisible(entry.isIntersecting),
      { rootMargin: "120px" }
    );
    io.observe(rootRef.current);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;

    let cancelled = false;

    const sleep = (ms: number) =>
      new Promise<void>((resolve) => {
        const t = setTimeout(resolve, ms);
        if (cancelled) clearTimeout(t);
      });

    async function play() {
      while (!cancelled) {
        let label: string;
        let script: Message[];
        if (pendingRef.current) {
          label = pendingRef.current.label;
          script = pendingRef.current.script;
          pendingRef.current = null;
        } else {
          const topic = TOPICS[topicIndexRef.current % TOPICS.length];
          topicIndexRef.current += 1;
          label = topic.label;
          script = topic.script;
        }

        setActiveLabel(label);
        setMessages([]);
        setStreaming(null);
        await sleep(400);

        for (const msg of script) {
          if (cancelled) return;

          // Typing indicator beat
          setTyping(msg.role);
          await sleep(THINK_BEFORE_MS);
          if (cancelled) return;
          setTyping(null);

          // Stream the text word-by-word
          const words = msg.content.split(" ");
          for (let i = 0; i < words.length; i++) {
            if (cancelled) return;
            const jitter = Math.random() * ASSISTANT_TYPING_JITTER_MS;
            await sleep(TYPING_MS_PER_WORD + jitter);
            setStreaming({
              role: msg.role,
              content: words.slice(0, i + 1).join(" "),
            });
          }

          // Commit
          setMessages((prev) => [...prev, msg]);
          setStreaming(null);
          await sleep(PAUSE_AFTER_MS);
        }

        await sleep(LOOP_RESET_MS);
      }
    }

    play();
    return () => {
      cancelled = true;
    };
  }, [visible, resetSignal]);

  // Auto-scroll on update
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [messages, streaming, typing]);

  return (
    <div
      ref={rootRef}
      className="glass rounded-2xl overflow-hidden shadow-2xl"
      style={{
        boxShadow: "0 20px 60px -20px var(--glow), 0 0 0 1px var(--border)",
      }}
    >
      {/* Window chrome */}
      <div
        className="flex items-center gap-2 px-3 sm:px-4 py-2.5 sm:py-3 border-b"
        style={{ borderColor: "var(--border)", background: "var(--bg-surface)" }}
      >
        <div className="flex gap-1.5 flex-shrink-0">
          <div className="w-2.5 h-2.5 rounded-full" style={{ background: "rgba(239,68,68,0.45)" }} />
          <div className="w-2.5 h-2.5 rounded-full" style={{ background: "rgba(245,158,11,0.45)" }} />
          <div className="w-2.5 h-2.5 rounded-full" style={{ background: "rgba(34,197,94,0.5)" }} />
        </div>
        <span
          className="text-[11px] sm:text-xs ml-1.5 sm:ml-2 tracking-wide truncate"
          style={{ color: "var(--text-tertiary)" }}
        >
          nanodwarf.app
        </span>
        <span
          className="ml-auto flex items-center gap-1.5 text-[9px] sm:text-[10px] uppercase tracking-[0.18em] flex-shrink-0"
          style={{ color: "var(--text-tertiary)" }}
        >
          <span className="inline-block w-1.5 h-1.5 rounded-full animate-pulse" style={{ background: "var(--accent)" }} />
          <span className="hidden sm:inline">Live </span>demo
        </span>
      </div>

      {/* Topic picker — pick a curated topic or type your own */}
      <div
        className="px-4 sm:px-5 py-3 border-b flex flex-col gap-2.5"
        style={{ borderColor: "var(--border)", background: "var(--bg-surface)" }}
      >
        <div className="flex items-center gap-2 flex-wrap">
          <span
            className="text-[10px] sm:text-[11px] uppercase tracking-[0.14em] flex-shrink-0"
            style={{ color: "var(--text-tertiary)" }}
          >
            Now researching
          </span>
          <span
            className="text-[11px] sm:text-xs px-2 py-0.5 rounded-full font-medium"
            style={{ background: "var(--accent)", color: "#fff" }}
          >
            {activeLabel}
          </span>
        </div>

        <form onSubmit={handleSubmit} className="flex items-center gap-2">
          <input
            value={topicInput}
            onChange={(e) => setTopicInput(e.target.value)}
            maxLength={MAX_TOPIC_LEN}
            placeholder="Type any topic, e.g. checkout abandonment…"
            className="flex-1 min-w-0 px-3 py-1.5 rounded-lg text-[12px] sm:text-[13px] outline-none"
            style={{
              background: "var(--bg-surface-2)",
              border: "1px solid var(--border)",
              color: "var(--text-primary)",
            }}
          />
          <button
            type="submit"
            className="flex-shrink-0 px-3 py-1.5 rounded-lg text-[12px] sm:text-[13px] font-medium"
            style={{ background: "var(--accent)", color: "#fff" }}
          >
            Ask Nano
          </button>
        </form>

        <div className="flex items-center gap-1.5 flex-wrap">
          {TOPICS.map((t) => (
            <button
              key={t.slug}
              onClick={() => loadTopic(t.label, t.script)}
              className="text-[11px] sm:text-[12px] px-2.5 py-1 rounded-full transition-colors"
              style={
                activeLabel === t.label
                  ? { background: "var(--accent)", color: "#fff" }
                  : {
                      background: "var(--bg-surface-2)",
                      color: "var(--text-secondary)",
                      border: "1px solid var(--border)",
                    }
              }
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Message stream — shorter on phones so the page doesn't feel like one giant demo */}
      <div
        ref={containerRef}
        className="h-[300px] sm:h-[380px] overflow-y-auto px-4 sm:px-5 py-4 sm:py-5 space-y-2.5 sm:space-y-3"
      >
        {messages.map((m, i) => (
          <Bubble key={i} role={m.role} content={m.content} />
        ))}
        {streaming && <Bubble role={streaming.role} content={streaming.content} cursor />}
        {typing && !streaming && <TypingDots role={typing} />}
      </div>
    </div>
  );
}

// ── Bubble ───────────────────────────────────────────────────────────────────

function Bubble({
  role,
  content,
  cursor,
}: {
  role: Role;
  content: string;
  cursor?: boolean;
}) {
  const isUser = role === "user";
  return (
    <div className={isUser ? "flex justify-end" : "flex justify-start"}>
      <div
        className="max-w-[85%] sm:max-w-[82%] px-3.5 sm:px-4 py-2.5 rounded-2xl text-[13px] sm:text-[14px] leading-[1.5] sm:leading-[1.55] whitespace-pre-wrap"
        style={
          isUser
            ? { background: "var(--accent)", color: "#fff" }
            : {
                background: "var(--bg-surface-2)",
                color: "var(--text-primary)",
                border: "1px solid var(--border)",
              }
        }
      >
        {content}
        {cursor && (
          <span
            className="inline-block w-[2px] ml-0.5 align-middle animate-pulse"
            style={{ background: "currentColor", height: "1em" }}
          />
        )}
      </div>
    </div>
  );
}

// ── Typing indicator (3 dots bubble) ─────────────────────────────────────────

function TypingDots({ role }: { role: Role }) {
  const isUser = role === "user";
  return (
    <div className={isUser ? "flex justify-end" : "flex justify-start"}>
      <div
        className="px-4 py-3 rounded-2xl flex items-center gap-1.5"
        style={
          isUser
            ? { background: "var(--accent)", opacity: 0.75 }
            : { background: "var(--bg-surface-2)", border: "1px solid var(--border)" }
        }
      >
        <Dot delay="0ms" />
        <Dot delay="150ms" />
        <Dot delay="300ms" />
      </div>
    </div>
  );
}

function Dot({ delay }: { delay: string }) {
  return (
    <span
      className="block w-1.5 h-1.5 rounded-full animate-bounce"
      style={{
        background: "var(--text-secondary)",
        animationDelay: delay,
        animationDuration: "1s",
      }}
    />
  );
}
