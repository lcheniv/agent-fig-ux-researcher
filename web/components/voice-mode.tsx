"use client";

/**
 * Voice mode for the participant chat.
 *
 * Wraps ElevenLabs Conversational AI via @elevenlabs/react. The agent itself
 * is configured to call our /api/saas/voice/llm endpoint, so the conductor
 * logic is shared with text mode — voice is just a different I/O layer.
 *
 * Flow:
 *   1. ConversationProvider gives us the context useConversation needs
 *   2. Ask /api/voice/signed-url for a one-time WebSocket URL
 *   3. Request mic permission
 *   4. startSession({ signedUrl, dynamicVariables: { session_id } })
 *   5. Render listening / speaking / connecting states with a calm visualizer
 *   6. Surface transcript events to the host page so the same message
 *      bubbles can render the spoken turns alongside typed ones
 */

import { useEffect, useRef, useState } from "react";
import { ConversationProvider, useConversation } from "@elevenlabs/react";
import { Mic, MicOff, Loader2, X } from "lucide-react";

type TranscriptHandler = (m: { role: "assistant" | "user"; content: string }) => void;

type Props = {
  sessionId: string;
  accent?: string;
  onTranscript?: TranscriptHandler;
  onClose?: () => void;
};

export function VoiceMode(props: Props) {
  return (
    <ConversationProvider>
      <VoiceModeInner {...props} />
    </ConversationProvider>
  );
}

type Phase = "idle" | "connecting" | "live" | "ended" | "error";

function VoiceModeInner({ sessionId, accent = "var(--accent)", onTranscript, onClose }: Props) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);

  // Refs so callback closures see the latest transcript handler
  const transcriptRef = useRef<TranscriptHandler | undefined>(onTranscript);
  transcriptRef.current = onTranscript;

  const conversation = useConversation({
    onConnect: () => setPhase("live"),
    onDisconnect: () => setPhase((p) => (p === "live" ? "ended" : p)),
    onError: (e: unknown) => {
      console.warn("Voice conversation error:", e);
      setError(typeof e === "string" ? e : (e as Error)?.message || "Voice error");
      setPhase("error");
    },
    onMessage: (msg: { source?: string; message?: string }) => {
      const role = msg.source === "user" ? "user" : "assistant";
      if (msg.message && transcriptRef.current) {
        transcriptRef.current({ role, content: msg.message });
      }
    },
  });

  // Clean up if the user navigates away mid-call.
  useEffect(() => {
    return () => {
      if (conversation.status === "connected") {
        conversation.endSession();
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function start() {
    setError(null);
    setPhase("connecting");
    try {
      // Mic permission. Throws if the user denies, surfaced as error state.
      await navigator.mediaDevices.getUserMedia({ audio: true });

      const r = await fetch(`/api/voice/signed-url?session_id=${encodeURIComponent(sessionId)}`);
      if (!r.ok) {
        const body = await r.json().catch(() => ({}));
        throw new Error(body.error || `Could not start voice (${r.status})`);
      }
      const { signed_url } = (await r.json()) as { signed_url: string };

      conversation.startSession({
        signedUrl: signed_url,
        dynamicVariables: { session_id: sessionId },
      });
    } catch (e) {
      setError((e as Error).message || "Could not start voice");
      setPhase("error");
    }
  }

  function stop() {
    conversation.endSession();
    setPhase("ended");
    onClose?.();
  }

  const isSpeaking = conversation.isSpeaking;
  const isLive = phase === "live";
  const isConnecting = phase === "connecting";

  return (
    <div
      className="rounded-2xl p-6 sm:p-8 glass flex flex-col items-center text-center"
      style={{ ["--accent" as never]: accent }}
    >
      <Visualizer state={phase} conversation={conversation} />

      <h3
        className="mt-5 text-lg sm:text-xl font-semibold tracking-tight"
        style={{ color: "var(--text-primary)" }}
      >
        {phase === "idle" && "Talk to Nano"}
        {phase === "connecting" && "Connecting…"}
        {phase === "live" && (isSpeaking ? "Nano is speaking" : "Listening")}
        {phase === "ended" && "Conversation ended"}
        {phase === "error" && "Something went wrong"}
      </h3>

      <p
        className="mt-2 text-sm leading-relaxed max-w-sm"
        style={{ color: "var(--text-secondary)" }}
      >
        {phase === "idle" && "Hands-free conversation. Just speak naturally, and Nano will respond. You'll need to allow microphone access on the next tap."}
        {phase === "connecting" && "Asking for mic permission and opening the line…"}
        {phase === "live" && (isSpeaking
          ? "Nano is talking. Wait a beat, then jump in whenever feels natural."
          : "Speak whenever you're ready. Nano picks up after you pause.")}
        {phase === "ended" && "You can switch back to typing or start a new voice call."}
        {phase === "error" && (error || "Voice mode hit a snag. You can try again or switch to typing.")}
      </p>

      <div className="mt-6 flex gap-3 flex-wrap justify-center">
        {phase === "idle" && (
          <button
            onClick={start}
            className="inline-flex items-center gap-2 px-5 py-3 rounded-xl font-medium glass-glow"
            style={{
              background: "var(--accent-grad)",
              color: "var(--text-on-accent, white)",
            }}
          >
            <Mic size={16} /> Start talking
          </button>
        )}
        {isConnecting && (
          <button
            disabled
            className="inline-flex items-center gap-2 px-5 py-3 rounded-xl font-medium opacity-70"
            style={{
              background: "var(--accent-grad)",
              color: "var(--text-on-accent, white)",
            }}
          >
            <Loader2 size={16} className="animate-spin" /> Connecting…
          </button>
        )}
        {isLive && (
          <button
            onClick={stop}
            className="inline-flex items-center gap-2 px-5 py-3 rounded-xl font-medium glass"
            style={{ color: "var(--text-primary)" }}
          >
            <MicOff size={16} /> End call
          </button>
        )}
        {(phase === "ended" || phase === "error") && (
          <>
            <button
              onClick={start}
              className="inline-flex items-center gap-2 px-5 py-3 rounded-xl font-medium glass-glow"
              style={{
                background: "var(--accent-grad)",
                color: "var(--text-on-accent, white)",
              }}
            >
              <Mic size={16} /> Try again
            </button>
            <button
              onClick={() => onClose?.()}
              className="inline-flex items-center gap-2 px-5 py-3 rounded-xl font-medium glass"
              style={{ color: "var(--text-primary)" }}
            >
              <X size={16} /> Back to typing
            </button>
          </>
        )}
      </div>
    </div>
  );
}

// ── Visualizer — Wispr-style live waveform ────────────────────────────────
//
// Reads real audio frequency data from the ElevenLabs hook so the bars
// actually move with the user's voice (when they're speaking) and with
// Nano's voice (when the agent is speaking). 24 bars, symmetric around the
// center, smoothed across frames so the motion looks alive but not jittery.

type ConvLike = {
  status: string;
  isSpeaking: boolean;
  getInputByteFrequencyData?: () => Uint8Array;
  getOutputByteFrequencyData?: () => Uint8Array;
};

function Visualizer({
  state,
  conversation,
}: {
  state: Phase;
  conversation: ConvLike;
}) {
  const BARS = 24;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const smoothedRef = useRef<number[]>(new Array(BARS).fill(0));
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (state !== "live") {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      // Decay bars on idle
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext("2d");
        ctx?.clearRect(0, 0, canvas.width, canvas.height);
      }
      smoothedRef.current = new Array(BARS).fill(0);
      return;
    }

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const accent = getCssVar(canvas, "--accent") || "#0284c7";

    const tick = () => {
      // Resize for HiDPI
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (canvas.width !== w * dpr) canvas.width = w * dpr;
      if (canvas.height !== h * dpr) canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      // Pull the right frequency source — output when AI speaking, input when user
      const speaking = conversation.isSpeaking;
      const getData = speaking
        ? conversation.getOutputByteFrequencyData
        : conversation.getInputByteFrequencyData;
      const raw = getData ? getData() : new Uint8Array(0);

      // Downsample raw FFT to BARS / 2 buckets and mirror to a symmetric strip.
      const half = Math.floor(BARS / 2);
      const buckets = new Array(half).fill(0);
      const lowEnd = Math.floor(raw.length * 0.04);   // skip DC + bottom rumble
      const highEnd = Math.floor(raw.length * 0.55);  // skip top hiss
      const span = Math.max(1, highEnd - lowEnd);
      const perBucket = Math.max(1, Math.floor(span / half));
      for (let b = 0; b < half; b++) {
        let sum = 0;
        for (let i = 0; i < perBucket; i++) {
          sum += raw[lowEnd + b * perBucket + i] ?? 0;
        }
        buckets[b] = (sum / perBucket) / 255;
      }
      // Mirror: [b2, b1, b0, b0, b1, b2] for symmetric look
      const targets = [...buckets.slice().reverse(), ...buckets];

      // Smooth toward targets so bars don't jitter on every frame
      const SMOOTH = speaking ? 0.45 : 0.55;
      const cur = smoothedRef.current;
      for (let i = 0; i < BARS; i++) cur[i] = cur[i] + (targets[i] - cur[i]) * SMOOTH;

      // Render the bars
      const barWidth = w / BARS * 0.55;
      const gap = w / BARS * 0.45;
      const minH = 4;
      const maxH = h * 0.72;
      ctx.fillStyle = accent;
      for (let i = 0; i < BARS; i++) {
        const amp = cur[i];
        // Idle baseline so bars don't fully collapse — a gentle breath even when quiet
        const baseline = 0.04 + Math.sin(performance.now() / 700 + i * 0.4) * 0.025;
        const v = Math.max(0, Math.min(1, amp + baseline));
        const barH = Math.max(minH, v * maxH);
        const x = i * (w / BARS) + (w / BARS - barWidth) / 2;
        const y = (h - barH) / 2;
        const r = Math.min(barWidth / 2, 4);
        roundedRect(ctx, x, y, barWidth, barH, r);
        ctx.fill();
      }

      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [state, conversation]);

  if (state === "connecting") {
    return (
      <div className="w-full h-24 sm:h-28 flex items-center justify-center">
        <Loader2 size={28} className="animate-spin" style={{ color: "var(--accent)" }} />
      </div>
    );
  }

  return (
    <div className="w-full max-w-md">
      <canvas
        ref={canvasRef}
        className="w-full h-24 sm:h-28"
        style={{ display: state === "idle" ? "none" : "block" }}
      />
      {state === "idle" && (
        <div className="w-32 h-32 sm:w-40 sm:h-40 mx-auto rounded-full flex items-center justify-center"
          style={{
            background: "var(--accent-grad)",
            boxShadow: "0 0 40px var(--glow-2), 0 0 80px var(--glow-2)",
          }}
        >
          <Mic size={32} style={{ color: "var(--text-on-accent, white)" }} />
        </div>
      )}
    </div>
  );
}

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function getCssVar(el: HTMLElement, name: string): string {
  return getComputedStyle(el).getPropertyValue(name).trim();
}
