"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, Loader2, Plus, Upload, X } from "lucide-react";

import { BackgroundLayer } from "@/components/orb";
import { Logo } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { saasApi, type Project } from "@/lib/saas-api";

export default function ConfigureForm({ project }: { project: Project }) {
  const router = useRouter();
  const [state, setState] = useState<Project>(project);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [roleDraft, setRoleDraft] = useState("");
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  async function uploadLogo(file: File) {
    setUploading(true);
    setUploadError(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const resp = await fetch("/api/upload/logo", { method: "POST", body: fd });
      const body = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(body.error || `Upload failed (${resp.status})`);
      update("brand_logo_url", body.url);
    } catch (e) {
      setUploadError((e as Error).message);
    } finally {
      setUploading(false);
    }
  }

  const update = <K extends keyof Project>(k: K, v: Project[K]) =>
    setState((s) => ({ ...s, [k]: v }));

  const addRole = () => {
    const r = roleDraft.trim();
    if (!r || state.participant_roles.includes(r)) return;
    update("participant_roles", [...state.participant_roles, r]);
    setRoleDraft("");
  };

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const updated = await saasApi.updateProject(project.slug, {
        name: state.name,
        agent_display_name: state.agent_display_name,
        agent_purpose: state.agent_purpose,
        intro_message: state.intro_message,
        audience_context: state.audience_context,
        research_goals: state.research_goals,
        participant_roles: state.participant_roles,
        session_duration_minutes: state.session_duration_minutes,
        questions_per_session: state.questions_per_session,
        synthesis_framework: state.synthesis_framework,
        language_default: state.language_default,
        brand_logo_url: state.brand_logo_url,
        brand_accent_hex: state.brand_accent_hex,
      });
      setState(updated);
      setSaved(true);
      router.refresh();
      setTimeout(() => setSaved(false), 1500);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="min-h-screen" style={{ color: "var(--text-primary)" }}>
      <BackgroundLayer />

      <header className="max-w-3xl mx-auto px-6 py-5 flex items-center justify-between">
        <Logo brand="Nanodwarf" tagline="UX Research" />
        <div className="flex items-center gap-2">
          <Link
            href={`/app/projects/${project.slug}`}
            className="text-sm inline-flex items-center gap-2"
            style={{ color: "var(--text-secondary)" }}
          >
            <ArrowLeft size={14} /> Back to project
          </Link>
          <ThemeToggle />
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-6 pb-16">
        <h1
          className="text-2xl font-bold tracking-tight mb-2"
          style={{ color: "var(--text-primary)" }}
        >
          Edit configuration
        </h1>
        <p className="text-sm mb-6" style={{ color: "var(--text-secondary)" }}>
          Updates take effect immediately for new interview sessions.
        </p>

        <div className="glass rounded-2xl p-6 space-y-4">
          <FieldRow label="Project name">
            <input
              type="text"
              value={state.name}
              onChange={(e) => update("name", e.target.value)}
              className="w-full px-4 py-2.5 rounded-xl outline-none"
              style={inputStyle}
            />
          </FieldRow>

          <FieldRow label="Agent display name">
            <input
              type="text"
              value={state.agent_display_name}
              onChange={(e) => update("agent_display_name", e.target.value)}
              className="w-full px-4 py-2.5 rounded-xl outline-none"
              style={inputStyle}
            />
          </FieldRow>

          <FieldRow label="Agent purpose (one line)">
            <input
              type="text"
              value={state.agent_purpose}
              onChange={(e) => update("agent_purpose", e.target.value)}
              className="w-full px-4 py-2.5 rounded-xl outline-none"
              style={inputStyle}
            />
          </FieldRow>

          <FieldRow label="Participant roles">
            <div
              className="flex flex-wrap gap-2 p-2 rounded-xl min-h-[48px]"
              style={{ background: "var(--bg-surface)", border: "1px solid var(--border)" }}
            >
              {state.participant_roles.map((r) => (
                <span
                  key={r}
                  className="inline-flex items-center gap-1.5 text-sm px-3 py-1 rounded-full"
                  style={{ background: "var(--chip-bg)", color: "var(--text-primary)" }}
                >
                  {r}
                  <button
                    onClick={() => update("participant_roles", state.participant_roles.filter((x) => x !== r))}
                    className="opacity-60 hover:opacity-100"
                  >
                    <X size={12} />
                  </button>
                </span>
              ))}
              <input
                type="text"
                value={roleDraft}
                onChange={(e) => setRoleDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === ",") {
                    e.preventDefault();
                    addRole();
                  }
                }}
                placeholder="Add a role…"
                className="flex-1 bg-transparent outline-none px-2 py-1 text-sm min-w-[140px]"
                style={{ color: "var(--text-primary)" }}
              />
              {roleDraft.trim() && (
                <button
                  onClick={addRole}
                  className="text-sm px-3 py-1.5 rounded-full inline-flex items-center gap-1"
                  style={{ background: "var(--accent)", color: "white" }}
                >
                  <Plus size={12} /> Add
                </button>
              )}
            </div>
          </FieldRow>

          <FieldRow label="Research goals">
            <textarea
              value={state.research_goals}
              onChange={(e) => update("research_goals", e.target.value)}
              rows={6}
              className="w-full px-4 py-3 rounded-xl outline-none resize-none"
              style={inputStyle}
            />
          </FieldRow>

          <FieldRow label="Audience context">
            <textarea
              value={state.audience_context}
              onChange={(e) => update("audience_context", e.target.value)}
              rows={3}
              className="w-full px-4 py-3 rounded-xl outline-none resize-none"
              style={inputStyle}
            />
          </FieldRow>

          <FieldRow label="Intro message">
            <textarea
              value={state.intro_message}
              onChange={(e) => update("intro_message", e.target.value)}
              rows={8}
              className="w-full px-4 py-3 rounded-xl outline-none resize-none text-sm leading-relaxed"
              style={inputStyle}
            />
          </FieldRow>

          <div className="grid grid-cols-2 gap-4">
            <FieldRow label="Session duration (minutes)">
              <input
                type="number"
                min={3}
                max={60}
                value={state.session_duration_minutes}
                onChange={(e) => update("session_duration_minutes", Number(e.target.value))}
                className="w-full px-4 py-2.5 rounded-xl outline-none"
                style={inputStyle}
              />
            </FieldRow>
            <FieldRow label="Questions per session">
              <input
                type="number"
                min={1}
                max={50}
                value={state.questions_per_session}
                onChange={(e) => update("questions_per_session", Number(e.target.value))}
                className="w-full px-4 py-2.5 rounded-xl outline-none"
                style={inputStyle}
              />
            </FieldRow>
          </div>

          {/* Brand customization — what participants see on the landing + chat */}
          <div
            className="pt-6 mt-4"
            style={{ borderTop: "1px solid var(--border)" }}
          >
            <h2
              className="text-sm font-semibold mb-1 uppercase tracking-wider"
              style={{ color: "var(--text-secondary)" }}
            >
              Brand
            </h2>
            <p className="text-xs mb-4" style={{ color: "var(--text-tertiary)" }}>
              When you share the public link, this is what your customers see.
              Both fields are optional — leave blank to use Nanodwarf's default.
            </p>

            <FieldRow label="Logo">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml,image/gif"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void uploadLogo(f);
                  e.target.value = "";
                }}
                className="hidden"
              />
              <div className="flex items-center gap-3">
                {state.brand_logo_url ? (
                  <div className="flex items-center gap-3 flex-1 px-3 py-2 rounded-xl"
                       style={{ background: "var(--bg-surface)", border: "1px solid var(--border)" }}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={state.brand_logo_url}
                      alt="Logo preview"
                      className="h-8 w-auto max-w-[120px] object-contain"
                    />
                    <span className="text-xs truncate flex-1"
                          style={{ color: "var(--text-tertiary)" }}>
                      {state.brand_logo_url.split("/").pop()}
                    </span>
                    <button
                      type="button"
                      onClick={() => update("brand_logo_url", null)}
                      className="text-xs px-2 py-1 rounded-md transition-colors hover:bg-[var(--bg-surface-2)]"
                      style={{ color: "var(--text-tertiary)" }}
                      aria-label="Remove logo"
                    >
                      Remove
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={uploading}
                    className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl border-2 border-dashed transition-colors hover:bg-[var(--bg-surface-2)] disabled:opacity-60 cursor-pointer"
                    style={{
                      borderColor: "var(--border)",
                      color: "var(--text-secondary)",
                    }}
                  >
                    {uploading
                      ? <><Loader2 size={16} className="animate-spin" /> Uploading…</>
                      : <><Upload size={16} /> Upload a logo</>
                    }
                  </button>
                )}
                {state.brand_logo_url && (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={uploading}
                    className="text-xs px-3 py-2 rounded-lg transition-colors hover:bg-[var(--bg-surface-2)] disabled:opacity-60"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    {uploading ? <Loader2 size={13} className="animate-spin" /> : "Replace"}
                  </button>
                )}
              </div>
              {uploadError && (
                <p className="text-xs mt-1.5" style={{ color: "var(--error)" }}>
                  {uploadError}
                </p>
              )}
              <p
                className="text-xs mt-1.5"
                style={{ color: "var(--text-tertiary)" }}
              >
                PNG, JPG, WEBP, SVG, or GIF up to 2 MB. Renders at 32px tall on the participant landing and chat.
              </p>
            </FieldRow>

            <FieldRow label="Accent color">
              <div className="flex items-center gap-3">
                <input
                  type="color"
                  value={state.brand_accent_hex ?? "#0ea5e9"}
                  onChange={(e) => update("brand_accent_hex", e.target.value)}
                  className="w-12 h-10 rounded-lg cursor-pointer"
                  style={{
                    background: "var(--bg-surface)",
                    border: "1px solid var(--border)",
                  }}
                  aria-label="Pick accent color"
                />
                <input
                  type="text"
                  placeholder="#0ea5e9"
                  value={state.brand_accent_hex ?? ""}
                  onChange={(e) => update("brand_accent_hex", e.target.value || null)}
                  className="flex-1 px-4 py-2.5 rounded-xl outline-none font-mono text-sm"
                  style={inputStyle}
                  pattern="^#[0-9A-Fa-f]{6}$"
                />
                {state.brand_accent_hex && (
                  <button
                    onClick={() => update("brand_accent_hex", null)}
                    className="text-xs px-3 py-2 rounded-lg"
                    style={{ color: "var(--text-tertiary)" }}
                    type="button"
                  >
                    Clear
                  </button>
                )}
              </div>
              <p
                className="text-xs mt-1.5"
                style={{ color: "var(--text-tertiary)" }}
              >
                Used for the Start button and accent details on the participant
                landing + chat.
              </p>
            </FieldRow>

            {(state.brand_logo_url || state.brand_accent_hex) && (
              <div
                className="mt-4 p-4 rounded-xl flex items-center gap-3"
                style={{ background: "var(--bg-surface)", border: "1px solid var(--border)" }}
              >
                <span
                  className="text-xs uppercase tracking-wider"
                  style={{ color: "var(--text-tertiary)" }}
                >
                  Preview:
                </span>
                {state.brand_logo_url && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={state.brand_logo_url} alt="Logo preview" className="h-7 w-auto" />
                )}
                {state.brand_accent_hex && (
                  <span
                    className="px-3 py-1 rounded-md text-xs font-medium"
                    style={{ background: state.brand_accent_hex, color: "#fff" }}
                  >
                    Start
                  </span>
                )}
              </div>
            )}
          </div>

          {error && (
            <div
              className="text-sm rounded-lg px-3 py-2"
              style={{ background: "var(--error-bg, #fee)", color: "var(--error, #c00)" }}
            >
              {error}
            </div>
          )}
        </div>

        <div className="mt-6 flex items-center justify-end gap-3">
          <Link
            href={`/app/projects/${project.slug}`}
            className="text-sm px-4 py-2.5 rounded-xl"
            style={{ color: "var(--text-secondary)" }}
          >
            Cancel
          </Link>
          <button
            onClick={save}
            disabled={saving}
            className="px-5 py-2.5 rounded-xl font-medium glass-glow inline-flex items-center gap-2 disabled:opacity-60"
            style={{ background: "var(--accent-grad)", color: "var(--text-on-accent, white)" }}
          >
            {saving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
            {saving ? "Saving…" : saved ? "Saved" : "Save changes"}
          </button>
        </div>
      </main>
    </div>
  );
}

function FieldRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span
        className="text-xs uppercase tracking-wider block mb-1.5"
        style={{ color: "var(--text-tertiary)" }}
      >
        {label}
      </span>
      {children}
    </label>
  );
}

const inputStyle: React.CSSProperties = {
  background: "var(--bg-surface)",
  border: "1px solid var(--border)",
  color: "var(--text-primary)",
};
