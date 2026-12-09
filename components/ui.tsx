"use client";

import { IconClip } from "@/components/icons";
import { useState, type ReactNode } from "react";
import { getSupabase, openFile, uploadFile, type Client, type Project } from "@/lib/supabase";

// ---------------------------------------------------------------------
// Komponen kecil
// ---------------------------------------------------------------------

export function Pill({ tone, children }: { tone: "green" | "amber" | "red" | "grey" | "blue"; children: ReactNode }) {
  return <span className={`pill tone-${tone}`}>{children}</span>;
}

/** Penanda klien backup (PMO secondary): data hanya bisa dilihat. */
export function BackupTag({ show }: { show: boolean }) {
  return show ? (
    <span className="pill tone-amber backup-tag" title="Anda PMO backup klien ini: hanya bisa melihat & download file">
      Backup · read-only
    </span>
  ) : null;
}

export function FileLink({ path, label = "Buka" }: { path: string | null | undefined; label?: string }) {
  const [err, setErr] = useState<string | null>(null);
  if (!path) return <span className="muted">—</span>;
  return (
    <>
      <button
        type="button"
        className="link"
        title={path.split("/").pop()}
        onClick={() => openFile(path).catch((e) => setErr(e instanceof Error ? e.message : String(e)))}
      >
        <IconClip size={14} /> {label}
      </button>
      {err && <span className="error small"> {err}</span>}
    </>
  );
}

export function ClientFilter({
  clients,
  value,
  onChange,
  allLabel = "Semua klien",
}: {
  clients: Client[];
  value: string;
  onChange: (v: string) => void;
  allLabel?: string;
}) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} aria-label="Filter klien">
      <option value="">{allLabel}</option>
      {clients.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
        </option>
      ))}
    </select>
  );
}

/** Upload file langsung ke Storage (tanpa form), lalu panggil onUploaded(path). */
export function DropFileButton({
  clientId,
  folder,
  label,
  accept,
  onUploaded,
}: {
  clientId: string | null;
  folder: string;
  label: string;
  accept?: string;
  onUploaded: (path: string) => Promise<void> | void;
}) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <label className={`button-like ${!clientId || busy ? "disabled" : ""}`} title={clientId ? "" : "Pilih klien dulu"}>
      {busy ? "Mengunggah…" : label}
      <input
        type="file"
        hidden
        accept={accept}
        disabled={!clientId || busy}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file || !clientId) return;
          setBusy(true);
          setMsg(null);
          try {
            const path = await uploadFile(clientId, folder, file);
            await onUploaded(path);
            setMsg(`Terunggah: ${file.name}`);
          } catch (err) {
            setMsg(err instanceof Error ? err.message : String(err));
          } finally {
            setBusy(false);
          }
        }}
      />
      {msg && <span className="small muted"> {msg}</span>}
    </label>
  );
}

// ---------------------------------------------------------------------
// Form generik untuk tabel V2
// ---------------------------------------------------------------------

export type Values = Record<string, unknown>;

export interface Field {
  key: string;
  label: string;
  type:
    | "text"
    | "textarea"
    | "date"
    | "month"
    | "number"
    | "select"
    | "bool"
    | "file"
    | "client"
    | "project"
    | "checklist";
  options?: { value: string; label: string }[] | ((v: Values) => { value: string; label: string }[]);
  required?: boolean;
  help?: string;
  placeholder?: string;
  /** Tampilkan field hanya jika fungsi ini true. */
  showIf?: (v: Values) => boolean;
  /** Folder storage untuk type "file", mis. "invoice". */
  folder?: string;
  accept?: string;
  /** Lebar penuh di grid form. */
  wide?: boolean;
}

export function RecordForm({
  table,
  title,
  fields,
  initial,
  clients,
  projects,
  onSaved,
  onCancel,
  validate,
  transform,
  canDelete,
}: {
  table: string;
  title: string;
  fields: Field[];
  initial: Values;
  clients: Client[];
  projects: Project[];
  onSaved: () => Promise<void> | void;
  onCancel: () => void;
  validate?: (v: Values) => string | null;
  /** Ubah payload sebelum simpan (mis. isi kolom turunan). */
  transform?: (v: Values) => Values;
  canDelete?: boolean;
}) {
  const [values, setValues] = useState<Values>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isEdit = typeof initial.id === "string";
  const set = (k: string, v: unknown) => setValues((cur) => ({ ...cur, [k]: v }));
  const clientId = (values.client_id as string) || null;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    for (const f of fields) {
      if (f.showIf && !f.showIf(values)) continue;
      const v = values[f.key];
      if (f.required && (v === undefined || v === null || v === "")) {
        setError(`${f.label} wajib diisi.`);
        return;
      }
    }
    const msg = validate?.(values);
    if (msg) {
      setError(msg);
      return;
    }
    let payload: Values = {};
    for (const f of fields) {
      let v = values[f.key];
      if (f.showIf && !f.showIf(values)) v = f.type === "bool" ? false : f.type === "checklist" ? {} : null;
      if (v === "" || v === undefined) v = null;
      if (f.type === "number" && v !== null) v = Number(v);
      if (f.type === "bool") v = Boolean(v);
      payload[f.key] = v;
    }
    if (transform) payload = transform({ ...values, ...payload });
    setBusy(true);
    const sb = getSupabase();
    const res = isEdit
      ? await sb.from(table).update(payload).eq("id", initial.id as string)
      : await sb.from(table).insert(payload);
    setBusy(false);
    if (res.error) {
      setError(res.error.message);
      return;
    }
    await onSaved();
  }

  async function remove() {
    if (!window.confirm("Hapus data ini?")) return;
    setBusy(true);
    const { error } = await getSupabase().from(table).delete().eq("id", initial.id as string);
    setBusy(false);
    if (error) setError(error.message);
    else await onSaved();
  }

  return (
    <form className="card form-card" onSubmit={save}>
      <h3>{(isEdit ? "Edit " : "Tambah ") + title}</h3>
      <div className="form-grid">
        {fields.map((f) => {
          if (f.showIf && !f.showIf(values)) return null;
          const v = values[f.key];
          const opts = typeof f.options === "function" ? f.options(values) : f.options ?? [];
          let input: ReactNode;
          switch (f.type) {
            case "textarea":
              input = (
                <textarea rows={3} value={(v as string) ?? ""} placeholder={f.placeholder} onChange={(e) => set(f.key, e.target.value)} />
              );
              break;
            case "date":
              input = <input type="date" value={(v as string) ?? ""} onChange={(e) => set(f.key, e.target.value)} />;
              break;
            case "month":
              input = <input type="month" value={(v as string) ?? ""} onChange={(e) => set(f.key, e.target.value)} />;
              break;
            case "number":
              input = (
                <input type="number" step="any" value={v === null || v === undefined ? "" : String(v)} placeholder={f.placeholder} onChange={(e) => set(f.key, e.target.value)} />
              );
              break;
            case "bool":
              input = <input type="checkbox" checked={Boolean(v)} onChange={(e) => set(f.key, e.target.checked)} />;
              break;
            case "select":
              input = (
                <select value={(v as string) ?? ""} onChange={(e) => set(f.key, e.target.value)}>
                  {!f.required && <option value="">—</option>}
                  {opts.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              );
              break;
            case "client":
              input = (
                <select
                  value={(v as string) ?? ""}
                  disabled={isEdit}
                  onChange={(e) => setValues((cur) => ({ ...cur, client_id: e.target.value, project_id: null }))}
                >
                  <option value="">Pilih klien…</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              );
              break;
            case "project":
              input = (
                <select value={(v as string) ?? ""} onChange={(e) => set(f.key, e.target.value)}>
                  <option value="">{f.required ? "Pilih project…" : "—"}</option>
                  {projects
                    .filter((p) => p.client_id === clientId)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                </select>
              );
              break;
            case "checklist": {
              const cur = (v as Record<string, boolean>) ?? {};
              input = (
                <div className="checklist">
                  {opts.map((o) => (
                    <label key={o.value} className="inline">
                      <input
                        type="checkbox"
                        checked={Boolean(cur[o.value])}
                        onChange={(e) => set(f.key, { ...cur, [o.value]: e.target.checked })}
                      />
                      {o.label}
                    </label>
                  ))}
                </div>
              );
              break;
            }
            case "file":
              input = (
                <div className="actions">
                  <FileLink path={v as string} label={v ? "File saat ini" : ""} />
                  <DropFileButton
                    clientId={clientId}
                    folder={f.folder ?? table}
                    accept={f.accept}
                    label={v ? "Ganti file" : "Upload file"}
                    onUploaded={(path) => set(f.key, path)}
                  />
                </div>
              );
              break;
            default:
              input = (
                <input type="text" value={(v as string) ?? ""} placeholder={f.placeholder} onChange={(e) => set(f.key, e.target.value)} />
              );
          }
          return (
            <label
              key={f.key}
              className={`${f.type === "bool" ? "inline" : ""} ${f.wide || f.type === "textarea" || f.type === "checklist" ? "wide" : ""}`}
            >
              {f.type === "bool" ? (
                <>
                  {input} {f.label}
                </>
              ) : (
                <>
                  <span>
                    {f.label}
                    {f.required ? " *" : ""}
                  </span>
                  {input}
                </>
              )}
              {f.help && <span className="muted small help">{f.help}</span>}
            </label>
          );
        })}
      </div>
      {error && <p className="error">{error}</p>}
      <div className="actions">
        <button type="submit" disabled={busy}>
          {busy ? "Menyimpan…" : "Simpan"}
        </button>
        <button type="button" className="secondary" onClick={onCancel} disabled={busy}>
          Batal
        </button>
        {isEdit && canDelete && (
          <button type="button" className="danger" onClick={remove} disabled={busy}>
            Hapus
          </button>
        )}
      </div>
    </form>
  );
}

/** State helper: form yang sedang terbuka (baru / edit). */
export function useEditor() {
  const [editing, setEditing] = useState<{ key: string; initial: Values } | null>(null);
  return {
    editing,
    open: (key: string, initial: Values) => {
      setEditing({ key, initial });
      setTimeout(() => window.scrollTo({ top: 0, behavior: "smooth" }), 0);
    },
    close: () => setEditing(null),
  };
}
