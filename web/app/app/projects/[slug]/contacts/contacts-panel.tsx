"use client";

// Single client component that handles list + 3 add methods + delete. Kept
// in one file to start; if it grows past ~400 lines we'll split out the modals.
import { useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  FileSpreadsheet,
  Loader2,
  Mail,
  Plus,
  Search,
  Send,
  Trash2,
  Upload,
  UserPlus,
  X,
} from "lucide-react";

import type { ContactRow, ContactStatus } from "@/lib/saas-server";

type InitialPayload = {
  contacts: ContactRow[];
  total: number;
  limit: number;
  offset: number;
};

type ImportResult = {
  added: number;
  skipped_duplicates: number;
  errors: { row: number; reason: string }[];
};

type Mode = null | "single" | "paste" | "upload";

const STATUS_LABEL: Record<ContactStatus, string> = {
  pending: "Pending",
  invited: "Invited",
  started: "Started",
  completed: "Completed",
  opted_out: "Opted out",
};

const STATUS_TONE: Record<ContactStatus, string> = {
  pending: "var(--chip-bg)",
  invited: "var(--accent)",
  started: "var(--accent)",
  completed: "#16a34a",
  opted_out: "var(--chip-bg)",
};

export default function ContactsPanel({
  slug,
  initial,
}: {
  slug: string;
  initial: InitialPayload;
}) {
  const [contacts, setContacts] = useState<ContactRow[]>(initial.contacts);
  const [total, setTotal] = useState(initial.total);
  const [mode, setMode] = useState<Mode>(null);
  const [search, setSearch] = useState("");
  const [importResult, setImportResult] = useState<ImportResult | null>(null);
  const [sendingIds, setSendingIds] = useState<Set<string>>(new Set());
  const [bulkSending, setBulkSending] = useState(false);
  const [sendResult, setSendResult] = useState<{ sent: number; failed: number } | null>(null);

  const pendingCount = useMemo(
    () => contacts.filter((c) => c.status === "pending").length,
    [contacts],
  );

  const filtered = useMemo(() => {
    if (!search.trim()) return contacts;
    const q = search.trim().toLowerCase();
    return contacts.filter(
      (c) =>
        c.email.toLowerCase().includes(q) ||
        c.name?.toLowerCase().includes(q) ||
        c.role?.toLowerCase().includes(q) ||
        c.segment?.toLowerCase().includes(q),
    );
  }, [contacts, search]);

  async function refresh() {
    const resp = await fetch(`/api/saas/projects/${slug}/contacts?limit=500`);
    if (!resp.ok) return;
    const json = (await resp.json()) as InitialPayload;
    setContacts(json.contacts);
    setTotal(json.total);
  }

  async function handleDelete(id: string) {
    if (!confirm("Remove this contact? They won't receive any invites.")) return;
    // Optimistic
    setContacts((prev) => prev.filter((c) => c.id !== id));
    setTotal((t) => Math.max(0, t - 1));
    const resp = await fetch(`/api/saas/projects/${slug}/contacts/${id}`, {
      method: "DELETE",
    });
    if (!resp.ok) {
      // Roll back on failure
      await refresh();
      alert("Could not remove contact. Try again.");
    }
  }

  function onImportComplete(result: ImportResult) {
    setImportResult(result);
    setMode(null);
    refresh();
  }

  async function handleSend(id: string) {
    setSendingIds((prev) => new Set(prev).add(id));
    try {
      const resp = await fetch(`/api/saas/projects/${slug}/contacts/${id}/invite`, {
        method: "POST",
      });
      if (!resp.ok) {
        const body = await resp.json().catch(() => ({}));
        alert(body.detail || "Could not send invitation");
        return;
      }
      // Server returns the updated contact — patch it into local state so the
      // status badge flips immediately without a full refetch.
      const json = (await resp.json()) as { sent: boolean; contact: ContactRow };
      setContacts((prev) => prev.map((c) => (c.id === id ? json.contact : c)));
    } finally {
      setSendingIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  }

  async function handleBulkSend() {
    if (pendingCount === 0 || bulkSending) return;
    if (!confirm(`Send invitations to ${pendingCount} pending ${pendingCount === 1 ? "contact" : "contacts"}?`)) return;
    setBulkSending(true);
    try {
      const resp = await fetch(`/api/saas/projects/${slug}/contacts/invite-all`, {
        method: "POST",
      });
      if (!resp.ok) {
        const body = await resp.json().catch(() => ({}));
        alert(body.detail || "Could not send invitations");
        return;
      }
      const json = (await resp.json()) as { sent: number; failed: number };
      setSendResult(json);
      await refresh();
    } finally {
      setBulkSending(false);
    }
  }

  return (
    <>
      {/* Action bar */}
      <div className="flex flex-wrap items-center gap-3 mb-5">
        <button
          onClick={() => setMode("single")}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium glass-glow"
          style={{ background: "var(--accent-grad)", color: "var(--text-on-accent, white)" }}
        >
          <Plus size={14} /> Add contact
        </button>
        <button
          onClick={() => setMode("paste")}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium glass"
          style={{ color: "var(--text-primary)" }}
        >
          <FileSpreadsheet size={14} /> Paste from spreadsheet
        </button>
        <button
          onClick={() => setMode("upload")}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium glass"
          style={{ color: "var(--text-primary)" }}
        >
          <Upload size={14} /> Upload file
        </button>

        <div className="ml-auto inline-flex items-center gap-3">
          {pendingCount > 0 && (
            <button
              onClick={handleBulkSend}
              disabled={bulkSending}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium glass-glow disabled:opacity-60"
              style={{ background: "var(--accent-grad)", color: "var(--text-on-accent, white)" }}
            >
              {bulkSending ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
              {bulkSending ? "Sending…" : `Send to ${pendingCount} pending`}
            </button>
          )}
          <div className="text-xs" style={{ color: "var(--text-tertiary)" }}>
            {total} {total === 1 ? "contact" : "contacts"}
          </div>
        </div>
      </div>

      {/* Import summary banner */}
      {importResult && (
        <ImportBanner result={importResult} onDismiss={() => setImportResult(null)} />
      )}

      {/* Bulk send summary */}
      {sendResult && (
        <SendBanner
          sent={sendResult.sent}
          failed={sendResult.failed}
          onDismiss={() => setSendResult(null)}
        />
      )}

      {/* Empty state OR list */}
      {contacts.length === 0 ? (
        <EmptyState onPick={(m) => setMode(m)} />
      ) : (
        <section className="glass rounded-2xl overflow-hidden">
          <div className="px-4 py-3 border-b" style={{ borderColor: "var(--border)" }}>
            <div className="relative">
              <Search
                size={14}
                className="absolute left-3 top-1/2 -translate-y-1/2"
                style={{ color: "var(--text-tertiary)" }}
              />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by email, name, role, or segment"
                className="w-full pl-9 pr-4 py-2 rounded-lg outline-none text-sm"
                style={{
                  background: "var(--bg-surface)",
                  color: "var(--text-primary)",
                  border: "1px solid var(--border)",
                }}
              />
            </div>
          </div>

          <ContactsTable
            rows={filtered}
            onDelete={handleDelete}
            onSend={handleSend}
            sendingIds={sendingIds}
          />
        </section>
      )}

      {/* Modals */}
      {mode === "single" && (
        <Modal title="Add a contact" onClose={() => setMode(null)}>
          <SingleAddForm slug={slug} onSuccess={() => { setMode(null); refresh(); }} />
        </Modal>
      )}
      {mode === "paste" && (
        <Modal title="Paste from spreadsheet" onClose={() => setMode(null)}>
          <PasteForm slug={slug} onComplete={onImportComplete} />
        </Modal>
      )}
      {mode === "upload" && (
        <Modal title="Upload .csv or .xlsx" onClose={() => setMode(null)}>
          <UploadForm slug={slug} onComplete={onImportComplete} />
        </Modal>
      )}
    </>
  );
}

// ── Sub-components ─────────────────────────────────────────────────────────

function EmptyState({ onPick }: { onPick: (m: Exclude<Mode, null>) => void }) {
  return (
    <section className="glass rounded-2xl p-10 text-center">
      <div className="inline-flex items-center justify-center w-12 h-12 rounded-full mb-4"
           style={{ background: "var(--chip-bg)" }}>
        <UserPlus size={22} style={{ color: "var(--accent)" }} />
      </div>
      <h2 className="text-xl font-semibold mb-2" style={{ color: "var(--text-primary)" }}>
        Add your first contacts
      </h2>
      <p className="text-sm max-w-md mx-auto mb-6" style={{ color: "var(--text-secondary)" }}>
        Bring in the people you want to interview. We&apos;ll generate a unique
        link for each one when you&apos;re ready to send invites.
      </p>
      <div className="grid sm:grid-cols-3 gap-3 max-w-2xl mx-auto">
        <PickCard icon={<Plus size={16} />} title="Add one" body="Type an email." onClick={() => onPick("single")} />
        <PickCard icon={<FileSpreadsheet size={16} />} title="Paste" body="From Sheets or Excel." onClick={() => onPick("paste")} />
        <PickCard icon={<Upload size={16} />} title="Upload" body=".csv or .xlsx file." onClick={() => onPick("upload")} />
      </div>
    </section>
  );
}

function PickCard({
  icon, title, body, onClick,
}: { icon: React.ReactNode; title: string; body: string; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="text-left p-4 rounded-xl glass transition-transform hover:-translate-y-0.5"
      style={{ color: "var(--text-primary)" }}
    >
      <div className="mb-2" style={{ color: "var(--accent)" }}>{icon}</div>
      <div className="font-medium text-sm mb-0.5">{title}</div>
      <div className="text-xs" style={{ color: "var(--text-tertiary)" }}>{body}</div>
    </button>
  );
}

function ContactsTable({
  rows,
  onDelete,
  onSend,
  sendingIds,
}: {
  rows: ContactRow[];
  onDelete: (id: string) => void;
  onSend: (id: string) => void;
  sendingIds: Set<string>;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr style={{ color: "var(--text-tertiary)" }}>
            <Th>Name</Th>
            <Th>Email</Th>
            <Th>Role</Th>
            <Th>Segment</Th>
            <Th>Status</Th>
            <Th className="w-32"></Th>
          </tr>
        </thead>
        <tbody>
          {rows.map((c) => {
            const sending = sendingIds.has(c.id);
            const canSend =
              c.status === "pending" || c.status === "invited";
            const sendLabel = c.status === "invited" ? "Resend" : "Send";
            return (
              <tr key={c.id} className="border-t" style={{ borderColor: "var(--border)" }}>
                <Td>{c.name || <span style={{ color: "var(--text-tertiary)" }}>—</span>}</Td>
                <Td>
                  <a href={`mailto:${c.email}`} className="hover:underline">
                    {c.email}
                  </a>
                </Td>
                <Td>{c.role || <span style={{ color: "var(--text-tertiary)" }}>—</span>}</Td>
                <Td>{c.segment || <span style={{ color: "var(--text-tertiary)" }}>—</span>}</Td>
                <Td>
                  <span
                    className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full"
                    style={{
                      background: STATUS_TONE[c.status],
                      color:
                        c.status === "completed" || c.status === "invited" || c.status === "started"
                          ? "white"
                          : "var(--text-secondary)",
                    }}
                  >
                    {STATUS_LABEL[c.status]}
                  </span>
                </Td>
                <Td>
                  <div className="inline-flex items-center gap-1 justify-end w-full">
                    {canSend && (
                      <button
                        onClick={() => onSend(c.id)}
                        disabled={sending}
                        aria-label={sendLabel}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs transition-opacity hover:opacity-100 opacity-80 disabled:opacity-50"
                        style={{ color: "var(--accent)" }}
                      >
                        {sending ? <Loader2 size={12} className="animate-spin" /> : <Send size={12} />}
                        {sendLabel}
                      </button>
                    )}
                    <button
                      onClick={() => onDelete(c.id)}
                      aria-label="Remove contact"
                      className="p-1.5 rounded transition-opacity hover:opacity-100 opacity-60"
                      style={{ color: "var(--text-tertiary)" }}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </Td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {rows.length === 0 && (
        <div className="p-8 text-center text-sm" style={{ color: "var(--text-tertiary)" }}>
          No contacts match your search.
        </div>
      )}
    </div>
  );
}

function Th({ children, className }: { children?: React.ReactNode; className?: string }) {
  return (
    <th className={`text-left text-[10px] uppercase tracking-wider font-medium px-4 py-2.5 ${className || ""}`}>
      {children}
    </th>
  );
}

function Td({ children }: { children: React.ReactNode }) {
  return <td className="px-4 py-3 align-middle">{children}</td>;
}

// ── Add forms ──────────────────────────────────────────────────────────────

function SingleAddForm({ slug, onSuccess }: { slug: string; onSuccess: () => void }) {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState("");
  const [segment, setSegment] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    const resp = await fetch(`/api/saas/projects/${slug}/contacts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, name: name || null, role: role || null, segment: segment || null }),
    });
    setLoading(false);
    if (!resp.ok) {
      const body = await resp.json().catch(() => ({}));
      setError(body.detail || "Could not add contact");
      return;
    }
    onSuccess();
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <FormField label="Email" required>
        <input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoFocus
          className="w-full px-3 py-2 rounded-lg outline-none text-sm"
          style={{ background: "var(--bg-surface)", border: "1px solid var(--border)", color: "var(--text-primary)" }}
        />
      </FormField>
      <div className="grid sm:grid-cols-2 gap-3">
        <FormField label="Name">
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full px-3 py-2 rounded-lg outline-none text-sm"
            style={{ background: "var(--bg-surface)", border: "1px solid var(--border)", color: "var(--text-primary)" }}
          />
        </FormField>
        <FormField label="Role">
          <input
            type="text"
            value={role}
            onChange={(e) => setRole(e.target.value)}
            className="w-full px-3 py-2 rounded-lg outline-none text-sm"
            style={{ background: "var(--bg-surface)", border: "1px solid var(--border)", color: "var(--text-primary)" }}
          />
        </FormField>
      </div>
      <FormField label="Segment (company or group, optional)">
        <input
          type="text"
          value={segment}
          onChange={(e) => setSegment(e.target.value)}
          className="w-full px-3 py-2 rounded-lg outline-none text-sm"
          style={{ background: "var(--bg-surface)", border: "1px solid var(--border)", color: "var(--text-primary)" }}
        />
      </FormField>
      {error && <ErrorRow>{error}</ErrorRow>}
      <button
        type="submit"
        disabled={loading}
        className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium glass-glow disabled:opacity-60"
        style={{ background: "var(--accent-grad)", color: "var(--text-on-accent, white)" }}
      >
        {loading ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
        {loading ? "Adding…" : "Add contact"}
      </button>
    </form>
  );
}

function PasteForm({
  slug,
  onComplete,
}: { slug: string; onComplete: (r: ImportResult) => void }) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!text.trim()) { setError("Paste at least one row first."); return; }
    setLoading(true);
    const resp = await fetch(`/api/saas/projects/${slug}/contacts/bulk`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ csv_text: text }),
    });
    setLoading(false);
    if (!resp.ok) {
      const body = await resp.json().catch(() => ({}));
      setError(body.detail || "Could not import");
      return;
    }
    onComplete(await resp.json());
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>
        Paste rows directly from Google Sheets or Excel. First row can be a header
        (we auto-detect <code>email</code>, <code>name</code>, <code>role</code>,{" "}
        <code>segment</code>, <code>phone</code>) or just start with email addresses.
      </p>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={10}
        autoFocus
        placeholder={"email\tname\trole\nada@example.com\tAda Lovelace\tHead of Product\ngrace@example.com\tGrace Hopper\tEngineer"}
        className="w-full px-3 py-2 rounded-lg outline-none text-sm font-mono"
        style={{ background: "var(--bg-surface)", border: "1px solid var(--border)", color: "var(--text-primary)" }}
      />
      {error && <ErrorRow>{error}</ErrorRow>}
      <button
        type="submit"
        disabled={loading}
        className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium glass-glow disabled:opacity-60"
        style={{ background: "var(--accent-grad)", color: "var(--text-on-accent, white)" }}
      >
        {loading ? <Loader2 size={14} className="animate-spin" /> : <FileSpreadsheet size={14} />}
        {loading ? "Importing…" : "Import contacts"}
      </button>
    </form>
  );
}

function UploadForm({
  slug,
  onComplete,
}: { slug: string; onComplete: (r: ImportResult) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [drag, setDrag] = useState(false);

  async function submit() {
    if (!file) return;
    setError(null);
    setLoading(true);
    const fd = new FormData();
    fd.append("file", file);
    const resp = await fetch(`/api/saas/projects/${slug}/contacts/upload`, {
      method: "POST",
      body: fd,
    });
    setLoading(false);
    if (!resp.ok) {
      const body = await resp.json().catch(() => ({}));
      setError(body.detail || "Could not import file");
      return;
    }
    onComplete(await resp.json());
  }

  return (
    <div className="space-y-3">
      <div
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          if (e.dataTransfer.files[0]) setFile(e.dataTransfer.files[0]);
        }}
        onClick={() => inputRef.current?.click()}
        className="rounded-xl p-8 text-center cursor-pointer transition-colors"
        style={{
          border: `2px dashed ${drag ? "var(--accent)" : "var(--border)"}`,
          background: drag ? "var(--chip-bg)" : "transparent",
        }}
      >
        <Upload size={22} className="mx-auto mb-3" style={{ color: "var(--text-tertiary)" }} />
        <div className="text-sm font-medium mb-1" style={{ color: "var(--text-primary)" }}>
          {file ? file.name : "Drop a .csv or .xlsx file here"}
        </div>
        <div className="text-xs" style={{ color: "var(--text-tertiary)" }}>
          {file ? `${(file.size / 1024).toFixed(1)} KB` : "or click to browse"}
        </div>
        <input
          ref={inputRef}
          type="file"
          accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          onChange={(e) => setFile(e.target.files?.[0] || null)}
          className="hidden"
        />
      </div>
      {error && <ErrorRow>{error}</ErrorRow>}
      <button
        type="button"
        onClick={submit}
        disabled={!file || loading}
        className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium glass-glow disabled:opacity-60"
        style={{ background: "var(--accent-grad)", color: "var(--text-on-accent, white)" }}
      >
        {loading ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
        {loading ? "Importing…" : "Import file"}
      </button>
    </div>
  );
}

// ── Shared bits ────────────────────────────────────────────────────────────

function Modal({
  title,
  children,
  onClose,
}: { title: string; children: React.ReactNode; onClose: () => void }) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: "var(--overlay-bg)" }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="glass rounded-2xl p-6 w-full max-w-lg"
      >
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-base font-semibold" style={{ color: "var(--text-primary)" }}>
            {title}
          </h3>
          <button
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 rounded transition-opacity hover:opacity-100 opacity-60"
            style={{ color: "var(--text-tertiary)" }}
          >
            <X size={16} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function FormField({
  label, required, children,
}: { label: string; required?: boolean; children: React.ReactNode }) {
  return (
    <label className="block">
      <span
        className="text-xs uppercase tracking-wider block mb-1.5"
        style={{ color: "var(--text-tertiary)" }}
      >
        {label}{required && " *"}
      </span>
      {children}
    </label>
  );
}

function ErrorRow({ children }: { children: React.ReactNode }) {
  return (
    <div
      className="text-sm rounded-lg px-3 py-2"
      style={{ background: "var(--error-bg, #fee)", color: "var(--error, #c00)" }}
    >
      {children}
    </div>
  );
}

function SendBanner({
  sent,
  failed,
  onDismiss,
}: { sent: number; failed: number; onDismiss: () => void }) {
  const hasFailures = failed > 0;
  return (
    <div
      className="glass rounded-2xl p-4 mb-5 flex items-start gap-3"
      style={{ borderLeft: `3px solid ${hasFailures ? "#f59e0b" : "#16a34a"}` }}
    >
      <Mail
        size={20}
        className="flex-shrink-0 mt-0.5"
        style={{ color: hasFailures ? "#f59e0b" : "#16a34a" }}
      />
      <div className="flex-1 text-sm">
        <div className="font-medium" style={{ color: "var(--text-primary)" }}>
          Sent {sent} {sent === 1 ? "invitation" : "invitations"}
          {hasFailures && (
            <span style={{ color: "var(--text-tertiary)" }}>
              {" "}· {failed} couldn&apos;t be sent
            </span>
          )}
        </div>
      </div>
      <button
        onClick={onDismiss}
        aria-label="Dismiss"
        className="p-1 rounded transition-opacity hover:opacity-100 opacity-60"
        style={{ color: "var(--text-tertiary)" }}
      >
        <X size={14} />
      </button>
    </div>
  );
}

function ImportBanner({
  result,
  onDismiss,
}: { result: ImportResult; onDismiss: () => void }) {
  const hasErrors = result.errors.length > 0;
  return (
    <div
      className="glass rounded-2xl p-4 mb-5 flex items-start gap-3"
      style={{ borderLeft: `3px solid ${hasErrors ? "#f59e0b" : "#16a34a"}` }}
    >
      <CheckCircle2
        size={20}
        className="flex-shrink-0 mt-0.5"
        style={{ color: hasErrors ? "#f59e0b" : "#16a34a" }}
      />
      <div className="flex-1 text-sm">
        <div className="font-medium mb-1" style={{ color: "var(--text-primary)" }}>
          Imported {result.added} {result.added === 1 ? "contact" : "contacts"}
          {result.skipped_duplicates > 0 && (
            <span style={{ color: "var(--text-tertiary)" }}>
              {" "}· {result.skipped_duplicates} duplicates skipped
            </span>
          )}
        </div>
        {hasErrors && (
          <details>
            <summary
              className="cursor-pointer text-xs"
              style={{ color: "var(--text-secondary)" }}
            >
              {result.errors.length} row{result.errors.length === 1 ? "" : "s"} couldn&apos;t be imported
            </summary>
            <ul className="mt-2 space-y-0.5 text-xs" style={{ color: "var(--text-tertiary)" }}>
              {result.errors.slice(0, 20).map((e) => (
                <li key={e.row}>Row {e.row}: {e.reason}</li>
              ))}
              {result.errors.length > 20 && (
                <li>…and {result.errors.length - 20} more</li>
              )}
            </ul>
          </details>
        )}
      </div>
      <button
        onClick={onDismiss}
        aria-label="Dismiss"
        className="p-1 rounded transition-opacity hover:opacity-100 opacity-60"
        style={{ color: "var(--text-tertiary)" }}
      >
        <X size={14} />
      </button>
    </div>
  );
}
