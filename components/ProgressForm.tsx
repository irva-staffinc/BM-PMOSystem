"use client";

import { useState, type FormEvent } from "react";
import { editableClients, getSupabase, type AppData } from "@/lib/supabase";
import { KPI_DEFINITIONS, kpiById, monthOf, todayWIB } from "@/lib/kpi";

const FORM_KPIS = KPI_DEFINITIONS.filter((d) => d.eventTypes.length > 0);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function ProgressForm({ data, onSaved }: { data: AppData; onSaved: () => void }) {
  const today = todayWIB();
  // Hanya klien di mana user PMO main (BM: semua). Backup tidak bisa menambah progres (RLS).
  const clients = editableClients(data, todayWIB());

  const [clientId, setClientId] = useState(clients[0]?.id ?? "");
  const [kpiId, setKpiId] = useState(FORM_KPIS[0].id);
  const [eventType, setEventType] = useState(FORM_KPIS[0].eventTypes[0].value);
  const [projectId, setProjectId] = useState("");
  const [workerId, setWorkerId] = useState("");
  const [eventDate, setEventDate] = useState(today);
  const [valueNumeric, setValueNumeric] = useState("");
  const [valueText, setValueText] = useState("");
  const [notes, setNotes] = useState("");
  const [evidenceUrl, setEvidenceUrl] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const def = kpiById(kpiId) ?? FORM_KPIS[0];
  const projects = data.projects.filter((p) => p.client_id === clientId && p.status === "ongoing");
  const showWorker = def.needsWorker || eventType === "position_filled";

  function selectKpi(id: number) {
    const next = kpiById(id) ?? FORM_KPIS[0];
    setKpiId(next.id);
    setEventType(next.eventTypes[0].value);
    setValueNumeric("");
    setValueText(next.id === 4 ? monthOf(today) : next.textOptions?.[0] ?? "");
    if (!next.needsProject) setProjectId("");
  }

  function validate(): string | null {
    if (!clientId) return "Pilih klien.";
    if (!eventDate) return "Tanggal kejadian wajib diisi.";
    if (eventDate > today) return "Tanggal kejadian tidak boleh melewati hari ini.";
    if (def.needsProject && !projectId) return "Pilih project.";
    if (def.needsWorker && !workerId.trim()) return "ID worker wajib diisi.";
    if (workerId.trim() && !UUID_RE.test(workerId.trim())) return "ID worker harus format UUID.";
    if (def.valueLabel && valueNumeric === "") return `${def.valueLabel} wajib diisi.`;
    if (valueNumeric !== "" && Number.isNaN(Number(valueNumeric))) return "Nilai harus angka.";
    if (def.id === 1) {
      const score = Number(valueNumeric);
      if (!Number.isInteger(score) || score < 1 || score > 10) return "Skor CSAT harus angka bulat 1–10.";
    }
    if (def.id === 4 && !/^\d{4}-\d{2}$/.test(valueText.trim())) return "Bulan pulse check harus format YYYY-MM.";
    if (evidenceUrl.trim() && !/^https?:\/\//i.test(evidenceUrl.trim())) return "Link bukti harus diawali http:// atau https://.";
    return null;
  }

  async function save(status: "draft" | "submitted", e?: FormEvent) {
    e?.preventDefault();
    setMessage(null);
    const problem = validate();
    if (problem) {
      setError(problem);
      return;
    }
    setSaving(true);
    setError(null);
    const { error } = await getSupabase()
      .from("progress_entries")
      .insert({
        kpi_definition_id: def.id,
        client_id: clientId,
        project_id: projectId || null,
        worker_id: workerId.trim() || null,
        event_type: eventType,
        event_date: eventDate,
        value_numeric: valueNumeric === "" ? null : Number(valueNumeric),
        value_text: valueText.trim() || null,
        notes: notes.trim() || null,
        evidence_url: evidenceUrl.trim() || null,
        created_by: data.me.id,
        status,
      });
    setSaving(false);
    if (error) {
      setError(error.message);
      return;
    }
    setMessage(status === "draft" ? "Draft tersimpan." : "Progres tersimpan dan menunggu verifikasi BM.");
    setValueNumeric("");
    setNotes("");
    setEvidenceUrl("");
    setWorkerId("");
    onSaved();
  }

  if (clients.length === 0) {
    return (
      <div className="card">
        <h2>Tambah Progres</h2>
        <p className="muted">Belum ada klien aktif di mana Anda PMO main. Klien backup hanya bisa dilihat. Hubungi Business Manager (BM).</p>
      </div>
    );
  }

  return (
    <form className="card form" onSubmit={(e) => save("submitted", e)}>
      <h2>Tambah Progres</h2>
      <p className="muted small">
        Isi setiap ada progres atau kejadian. Tanggal kejadian menentukan periode KPI; tanggal input dicatat otomatis.
      </p>
      <p className="muted small">
        V2: Capital Multiplier (KPI-05) dihitung dari Invoice Tracker, Fulfillment (KPI-06) dari board Fulfillment AMS, dan
        MBR (KPI-09) dari menu MBR. CSAT/Pulse, PKS, kontrak worker, POD & PCA lebih lengkap diisi di menu
        &quot;CSAT · PKS · Kontrak · POD/PCA&quot;.
      </p>

      <label>
        Klien
        <select
          value={clientId}
          onChange={(e) => {
            setClientId(e.target.value);
            setProjectId("");
          }}
        >
          {clients.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>

      <label>
        KPI
        <select value={kpiId} onChange={(e) => selectKpi(Number(e.target.value))}>
          {FORM_KPIS.map((d) => (
            <option key={d.id} value={d.id}>
              {d.code} — {d.name}
            </option>
          ))}
        </select>
      </label>

      {def.eventTypes.length > 1 && (
        <label>
          Jenis progres
          <select value={eventType} onChange={(e) => setEventType(e.target.value)}>
            {def.eventTypes.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
      )}

      <label>
        Tanggal kejadian
        <input type="date" value={eventDate} max={today} onChange={(e) => setEventDate(e.target.value)} />
      </label>

      {(def.needsProject || projects.length > 0) && (
        <label>
          Project {def.needsProject ? "" : "(opsional)"}
          <select value={projectId} onChange={(e) => setProjectId(e.target.value)}>
            <option value="">— pilih project —</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      )}

      {showWorker && (
        <label>
          ID worker (UUID){def.needsWorker ? "" : " (opsional)"}
          <input value={workerId} onChange={(e) => setWorkerId(e.target.value)} placeholder="xxxxxxxx-xxxx-..." />
        </label>
      )}

      {def.valueLabel && (
        <label>
          {def.valueLabel}
          <input
            type="number"
            step={def.id === 1 ? 1 : "any"}
            min={def.id === 1 ? 1 : undefined}
            max={def.id === 1 ? 10 : undefined}
            value={valueNumeric}
            onChange={(e) => setValueNumeric(e.target.value)}
          />
        </label>
      )}

      {def.textLabel && (
        <label>
          {def.textLabel}
          {def.textOptions ? (
            <select value={valueText} onChange={(e) => setValueText(e.target.value)}>
              <option value="">— pilih —</option>
              {def.textOptions.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          ) : (
            <input
              value={valueText}
              onChange={(e) => setValueText(e.target.value)}
              placeholder={def.id === 4 ? monthOf(today) : ""}
            />
          )}
        </label>
      )}

      <label>
        Link bukti (opsional)
        <input
          type="url"
          value={evidenceUrl}
          onChange={(e) => setEvidenceUrl(e.target.value)}
          placeholder="https://drive.google.com/..."
        />
      </label>

      <label>
        Catatan (opsional)
        <textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </label>

      {error && <p className="error">{error}</p>}
      {message && <p className="success">{message}</p>}

      <div className="actions">
        <button type="submit" disabled={saving}>
          {saving ? "Menyimpan…" : "Submit"}
        </button>
        <button type="button" className="secondary" disabled={saving} onClick={() => save("draft")}>
          Simpan draft
        </button>
      </div>
    </form>
  );
}
