"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Loader2,
  Plus,
  Sparkles,
  Target,
  Users,
  X,
} from "lucide-react";

import { BackgroundLayer } from "@/components/orb";
import { Logo } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { saasApi } from "@/lib/saas-api";

type WizardState = {
  name: string;
  agent_display_name: string;
  agent_purpose: string;
  audience_context: string;
  research_goals: string;
  participant_roles: string[];
  intro_message: string;
};

const DEFAULT_INTRO =
  "Hi! I'm {agent_name}, here to learn about your work and where better tools could genuinely make your day easier.\n\n" +
  "No survey, no right or wrong answers — just a real conversation. Takes about 10 to 12 minutes, and what you share goes directly to the team deciding what gets built and improved next.\n\n" +
  "To start: what's your name and what's your role?";

const STEPS = [
  { id: 1, label: "Name" },
  { id: 2, label: "Audience" },
  { id: 3, label: "Goals" },
  { id: 4, label: "Intro" },
  { id: 5, label: "Review" },
] as const;

export default function NewProjectPage() {
  const router = useRouter();
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5>(1);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [state, setState] = useState<WizardState>({
    name: "",
    agent_display_name: "Research Assistant",
    agent_purpose: "",
    audience_context: "",
    research_goals: "",
    participant_roles: [],
    intro_message: DEFAULT_INTRO,
  });

  const update = <K extends keyof WizardState>(key: K, value: WizardState[K]) =>
    setState((s) => ({ ...s, [key]: value }));

  // Validation per step
  const canContinue = useMemo(() => {
    if (step === 1) return state.name.trim().length >= 3;
    if (step === 2) return state.participant_roles.length >= 1;
    if (step === 3) return state.research_goals.trim().length >= 8;
    if (step === 4) return state.intro_message.trim().length >= 30;
    return true;
  }, [step, state]);

  async function submit() {
    setSubmitting(true);
    setError(null);
    try {
      const created = await saasApi.createProject(state as Partial<typeof state>);
      router.push(`/app/projects/${created.slug}`);
    } catch (e) {
      setError((e as Error).message);
      setSubmitting(false);
    }
  }

  // Live preview of the bot's first message
  const previewIntro = state.intro_message.replace(
    "{agent_name}",
    state.agent_display_name || "Research Assistant",
  );

  return (
    <div className="min-h-screen" style={{ color: "var(--text-primary)" }}>
      <BackgroundLayer />

      <header className="max-w-5xl mx-auto px-6 py-5 flex items-center justify-between">
        <Logo brand="Nanodwarf" tagline="UX Research" />
        <div className="flex items-center gap-2">
          <Link
            href="/app"
            className="text-sm inline-flex items-center gap-2"
            style={{ color: "var(--text-secondary)" }}
          >
            <ArrowLeft size={14} /> Back to projects
          </Link>
          <ThemeToggle />
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-6 pb-16">
        <Stepper current={step} />

        <div className="grid lg:grid-cols-[1.2fr_1fr] gap-6 mt-8">
          {/* Left: form */}
          <div className="glass rounded-2xl p-7 min-h-[420px] flex flex-col">
            {step === 1 && <StepName state={state} update={update} />}
            {step === 2 && <StepAudience state={state} update={update} />}
            {step === 3 && <StepGoals state={state} update={update} />}
            {step === 4 && <StepIntro state={state} update={update} />}
            {step === 5 && <StepReview state={state} />}

            {error && (
              <div
                className="mt-4 text-sm rounded-lg px-3 py-2"
                style={{ background: "var(--error-bg, #fee)", color: "var(--error, #c00)" }}
              >
                {error}
              </div>
            )}

            <div className="flex-1" />

            <div className="mt-6 flex items-center justify-between">
              <button
                onClick={() => setStep((s) => (s > 1 ? ((s - 1) as typeof step) : s))}
                disabled={step === 1}
                className="text-sm px-4 py-2 rounded-lg disabled:opacity-30 inline-flex items-center gap-2"
                style={{ color: "var(--text-secondary)" }}
              >
                <ArrowLeft size={14} /> Back
              </button>
              {step < 5 ? (
                <button
                  onClick={() => setStep((s) => (s + 1) as typeof step)}
                  disabled={!canContinue}
                  className="px-5 py-2.5 rounded-xl font-medium glass-glow inline-flex items-center gap-2 disabled:opacity-50"
                  style={{
                    background: "var(--accent-grad)",
                    color: "var(--text-on-accent, white)",
                  }}
                >
                  Continue <ArrowRight size={14} />
                </button>
              ) : (
                <button
                  onClick={submit}
                  disabled={submitting}
                  className="px-5 py-2.5 rounded-xl font-medium glass-glow inline-flex items-center gap-2 disabled:opacity-60"
                  style={{
                    background: "var(--accent-grad)",
                    color: "var(--text-on-accent, white)",
                  }}
                >
                  {submitting ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                  {submitting ? "Creating…" : "Create project"}
                </button>
              )}
            </div>
          </div>

          {/* Right: live preview */}
          <aside className="glass rounded-2xl p-6">
            <div
              className="text-xs uppercase tracking-wider mb-3 inline-flex items-center gap-2"
              style={{ color: "var(--text-tertiary)" }}
            >
              <Sparkles size={12} /> Participant preview
            </div>
            <div
              className="rounded-xl p-4 text-sm whitespace-pre-line leading-relaxed"
              style={{
                background: "var(--bg-surface)",
                border: "1px solid var(--border)",
                color: "var(--text-primary)",
              }}
            >
              {previewIntro}
            </div>
            <div
              className="text-xs mt-3"
              style={{ color: "var(--text-tertiary)" }}
            >
              This is what participants see when they click an invite link.
              Update the intro in step 4.
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
}

// ── Stepper ─────────────────────────────────────────────────────────────────

function Stepper({ current }: { current: number }) {
  return (
    <ol className="flex items-center gap-2 sm:gap-4">
      {STEPS.map((s, i) => {
        const done = s.id < current;
        const active = s.id === current;
        return (
          <li key={s.id} className="flex items-center gap-2 sm:gap-3">
            <div
              className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold transition-colors"
              style={{
                background: active || done ? "var(--accent)" : "var(--chip-bg)",
                color: active || done ? "white" : "var(--text-tertiary)",
              }}
            >
              {done ? <Check size={14} /> : s.id}
            </div>
            <span
              className="text-xs sm:text-sm hidden sm:inline"
              style={{ color: active ? "var(--text-primary)" : "var(--text-tertiary)" }}
            >
              {s.label}
            </span>
            {i < STEPS.length - 1 && (
              <div className="w-4 sm:w-8 h-px" style={{ background: "var(--border)" }} />
            )}
          </li>
        );
      })}
    </ol>
  );
}

// ── Steps ───────────────────────────────────────────────────────────────────

function StepHeader({ icon, title, hint }: { icon: React.ReactNode; title: string; hint: string }) {
  return (
    <div className="mb-5">
      <div
        className="w-10 h-10 rounded-lg flex items-center justify-center mb-3"
        style={{ background: "var(--chip-bg)", color: "var(--accent)" }}
      >
        {icon}
      </div>
      <h2 className="text-xl font-semibold mb-1" style={{ color: "var(--text-primary)" }}>
        {title}
      </h2>
      <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
        {hint}
      </p>
    </div>
  );
}

function StepName({
  state,
  update,
}: {
  state: WizardState;
  update: <K extends keyof WizardState>(k: K, v: WizardState[K]) => void;
}) {
  return (
    <div>
      <StepHeader
        icon={<Target size={18} />}
        title="What are you researching?"
        hint="Give your project a short, memorable name. You can rename it later."
      />
      <label className="block">
        <span className="text-xs uppercase tracking-wider block mb-1.5" style={{ color: "var(--text-tertiary)" }}>
          Project name
        </span>
        <input
          type="text"
          value={state.name}
          autoFocus
          onChange={(e) => update("name", e.target.value)}
          placeholder="e.g. Onboarding Flow Q2"
          className="w-full px-4 py-3 rounded-xl outline-none"
          style={{
            background: "var(--bg-surface)",
            border: "1px solid var(--border)",
            color: "var(--text-primary)",
          }}
        />
      </label>

      <label className="block mt-4">
        <span className="text-xs uppercase tracking-wider block mb-1.5" style={{ color: "var(--text-tertiary)" }}>
          What should the AI researcher call itself?
        </span>
        <input
          type="text"
          value={state.agent_display_name}
          onChange={(e) => update("agent_display_name", e.target.value)}
          placeholder="Research Assistant"
          className="w-full px-4 py-3 rounded-xl outline-none"
          style={{
            background: "var(--bg-surface)",
            border: "1px solid var(--border)",
            color: "var(--text-primary)",
          }}
        />
        <p className="text-xs mt-1.5" style={{ color: "var(--text-tertiary)" }}>
          This name shows up in the intro message via the {"{agent_name}"} placeholder.
        </p>
      </label>
    </div>
  );
}

function StepAudience({
  state,
  update,
}: {
  state: WizardState;
  update: <K extends keyof WizardState>(k: K, v: WizardState[K]) => void;
}) {
  const [draft, setDraft] = useState("");

  const addRole = () => {
    const r = draft.trim();
    if (!r) return;
    if (state.participant_roles.includes(r)) return;
    update("participant_roles", [...state.participant_roles, r]);
    setDraft("");
  };

  const removeRole = (r: string) =>
    update(
      "participant_roles",
      state.participant_roles.filter((x) => x !== r),
    );

  return (
    <div>
      <StepHeader
        icon={<Users size={18} />}
        title="Who are you talking to?"
        hint="List the roles or segments you're interviewing. The AI uses these to ask the right follow-ups."
      />

      <label className="block">
        <span className="text-xs uppercase tracking-wider block mb-1.5" style={{ color: "var(--text-tertiary)" }}>
          Participant roles
        </span>
        <div
          className="flex flex-wrap gap-2 p-2 rounded-xl min-h-[56px]"
          style={{
            background: "var(--bg-surface)",
            border: "1px solid var(--border)",
          }}
        >
          {state.participant_roles.map((r) => (
            <span
              key={r}
              className="inline-flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-full"
              style={{ background: "var(--chip-bg)", color: "var(--text-primary)" }}
            >
              {r}
              <button onClick={() => removeRole(r)} aria-label={`Remove ${r}`} className="opacity-60 hover:opacity-100">
                <X size={12} />
              </button>
            </span>
          ))}
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === ",") {
                e.preventDefault();
                addRole();
              }
            }}
            placeholder="Type a role and press Enter…"
            className="flex-1 bg-transparent outline-none px-2 py-1 text-sm min-w-[180px]"
            style={{ color: "var(--text-primary)" }}
          />
          {draft.trim() && (
            <button
              onClick={addRole}
              className="text-sm px-3 py-1.5 rounded-full inline-flex items-center gap-1"
              style={{ background: "var(--accent)", color: "white" }}
            >
              <Plus size={12} /> Add
            </button>
          )}
        </div>
      </label>

      <label className="block mt-4">
        <span className="text-xs uppercase tracking-wider block mb-1.5" style={{ color: "var(--text-tertiary)" }}>
          Audience context (optional)
        </span>
        <textarea
          value={state.audience_context}
          onChange={(e) => update("audience_context", e.target.value)}
          rows={3}
          placeholder="e.g. Mid-market sales teams using our CRM for the last 6+ months. Most use mobile too."
          className="w-full px-4 py-3 rounded-xl outline-none resize-none"
          style={{
            background: "var(--bg-surface)",
            border: "1px solid var(--border)",
            color: "var(--text-primary)",
          }}
        />
      </label>
    </div>
  );
}

function StepGoals({
  state,
  update,
}: {
  state: WizardState;
  update: <K extends keyof WizardState>(k: K, v: WizardState[K]) => void;
}) {
  return (
    <div>
      <StepHeader
        icon={<Sparkles size={18} />}
        title="What are you trying to learn?"
        hint="Be specific. The AI uses this to steer questions and follow-ups."
      />
      <label className="block">
        <span className="text-xs uppercase tracking-wider block mb-1.5" style={{ color: "var(--text-tertiary)" }}>
          Research goals
        </span>
        <textarea
          value={state.research_goals}
          autoFocus
          onChange={(e) => update("research_goals", e.target.value)}
          rows={8}
          placeholder={
            "e.g.\n• Where is the current onboarding flow losing people?\n• What do power users wish existed?\n• How does this fit their daily workflow?"
          }
          className="w-full px-4 py-3 rounded-xl outline-none resize-none"
          style={{
            background: "var(--bg-surface)",
            border: "1px solid var(--border)",
            color: "var(--text-primary)",
          }}
        />
      </label>

      <label className="block mt-4">
        <span className="text-xs uppercase tracking-wider block mb-1.5" style={{ color: "var(--text-tertiary)" }}>
          Agent purpose (optional)
        </span>
        <input
          type="text"
          value={state.agent_purpose}
          onChange={(e) => update("agent_purpose", e.target.value)}
          placeholder="e.g. learning how our onboarding actually feels in week 1"
          className="w-full px-4 py-3 rounded-xl outline-none"
          style={{
            background: "var(--bg-surface)",
            border: "1px solid var(--border)",
            color: "var(--text-primary)",
          }}
        />
        <p className="text-xs mt-1.5" style={{ color: "var(--text-tertiary)" }}>
          One-line summary of what the AI is here to do. Shown subtly to participants.
        </p>
      </label>
    </div>
  );
}

function StepIntro({
  state,
  update,
}: {
  state: WizardState;
  update: <K extends keyof WizardState>(k: K, v: WizardState[K]) => void;
}) {
  return (
    <div>
      <StepHeader
        icon={<Sparkles size={18} />}
        title="What does the AI say first?"
        hint="This is the bot's opening message. Use {agent_name} as a placeholder for the researcher's name."
      />
      <label className="block">
        <span className="text-xs uppercase tracking-wider block mb-1.5" style={{ color: "var(--text-tertiary)" }}>
          Intro message
        </span>
        <textarea
          value={state.intro_message}
          autoFocus
          onChange={(e) => update("intro_message", e.target.value)}
          rows={10}
          className="w-full px-4 py-3 rounded-xl outline-none resize-none font-sans text-sm leading-relaxed"
          style={{
            background: "var(--bg-surface)",
            border: "1px solid var(--border)",
            color: "var(--text-primary)",
          }}
        />
      </label>
      <button
        onClick={() => update("intro_message", DEFAULT_INTRO)}
        className="text-xs mt-2 underline-offset-2 hover:underline"
        style={{ color: "var(--text-tertiary)" }}
      >
        Reset to default
      </button>
    </div>
  );
}

function StepReview({ state }: { state: WizardState }) {
  return (
    <div>
      <StepHeader
        icon={<Check size={18} />}
        title="Looks good?"
        hint="Review your project. You can edit any of this after creation."
      />

      <dl className="space-y-3 text-sm">
        <ReviewRow label="Project name" value={state.name} />
        <ReviewRow label="Agent name" value={state.agent_display_name} />
        {state.agent_purpose && <ReviewRow label="Agent purpose" value={state.agent_purpose} />}
        <ReviewRow
          label="Roles"
          value={state.participant_roles.join(", ") || "—"}
        />
        {state.audience_context && (
          <ReviewRow label="Audience" value={state.audience_context} multiline />
        )}
        <ReviewRow label="Goals" value={state.research_goals} multiline />
      </dl>
    </div>
  );
}

function ReviewRow({
  label,
  value,
  multiline = false,
}: {
  label: string;
  value: string;
  multiline?: boolean;
}) {
  return (
    <div className="grid grid-cols-[140px_1fr] gap-3 items-start">
      <dt
        className="text-xs uppercase tracking-wider pt-0.5"
        style={{ color: "var(--text-tertiary)" }}
      >
        {label}
      </dt>
      <dd
        className={multiline ? "whitespace-pre-line" : ""}
        style={{ color: "var(--text-primary)" }}
      >
        {value}
      </dd>
    </div>
  );
}
