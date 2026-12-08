"use client";

import { useState } from "react";
import { getSupabase, isManager, type AppData, type ProgressEntry } from "@/lib/supabase";
import {
  STATUS_LABEL,
  addMonths,
  computeKpis,
  csatByClient,
  eventTypeLabel,
  formatDate,
  formatMonth,
  kpiById,
  mbrCountdown,
  monthOf,
  pulseFlags,
  rollup,
  todayWIB,
} from "@/lib/kpi";

const ENTRY_STATUS_LABEL: Record<ProgressEntry["status"], string> = {
  draft: "Draft",
  submitted: "Submitted",
  verified: "Verified",
  rejected: "Rejected",
};

export default function Dashboard({ data, onChanged }: { data: AppData; onChanged: () => void }) {
  const today = todayWIB();
  const currentMonth = monthOf(today);
  const [month, setMonth] = useState(currentMonth);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const isAdmin = isManager(data.me);
  const input = { month, today, clients: data.clients, projects: data.projects, entries: data.entries, v2: data.v2 };
  const kpis = computeKpis(input);
  const overall = rollup(kpis.map((k) => k.status));
  const csat = csatByClient(input);
  const flags = pulseFlags(input);
  const countdown = mbrCountdown(today);

  const clientName = new Map(data.clients.map((c) => [c.id, c.name]));
  const projectName = new Map(data.projects.map((p) => [p.id, p.name]));
  const userName = new Map(data.users.map((u) => [u.id, u.name]));
  const monthEntries = data.entries.filter((e) => monthOf(e.event_date) === month);
  const pendingCount = data.entries.filter((e) => e.status === "submitted").length;
  const monthOptions = Array.from({ length: 12 }, (_, i) => addMonths(currentMonth, -i));

  async function changeStatus(entry: ProgressEntry, status: ProgressEntry["status"]) {
    setBusyId(entry.id);
    setError(null);
    const { error } = await getSupabase().from("progress_entries").update({ status }).eq("id", entry.id);
    setBusyId(null);
    if (error) setError(error.message);
    else onChanged();
  }

  async function deleteDraft(entry: ProgressEntry) {
    if (!window.confirm("Hapus draft ini?")) return;
    setBusyId(entry.id);
    setError(null);
    const { error } = await getSupabase().from("progress_entries").delete().eq("id", entry.id);
    setBusyId(null);
    if (error) setError(error.message);
    else onChanged();
  }

  return (
    <div className="stack">
      <header className="page-head">
        <div>
          <span className="eyebrow">Ringkasan</span>
          <h2>{isAdmin ? "Dashboard BM / Admin" : "Dashboard PMO"}</h2>
          <p className="muted">
            {isAdmin
              ? `Semua klien dan PMO · ${pendingCount} entri menunggu verifikasi`
              : `Klien yang di-assign ke Anda (${data.clients.length})`}
          </p>
        </div>
        <label className="inline">
          Periode
          <select value={month} onChange={(e) => setMonth(e.target.value)}>
            {monthOptions.map((m) => (
              <option key={m} value={m}>
                {formatMonth(m)}
              </option>
            ))}
          </select>
        </label>
      </header>

      {countdown && <div className={`banner banner-${countdown.tone}`}>{countdown.text}</div>}

      {flags.length > 0 && (
        <div className="banner banner-warning">
          Pulse check {formatMonth(currentMonth)} belum submit: {flags.map((c) => c.name).join(", ")}
        </div>
      )}

      <div className={`overall status-${overall}`}>
        <span>Status keseluruhan · {formatMonth(month)}</span>
        <strong>{STATUS_LABEL[overall]}</strong>
        <span className="overall-counts">
          {(["on_track", "at_risk", "off_track", "na"] as const).map((st) => (
            <span key={st} className={`status-text st-${st}`}>
              {kpis.filter((k) => k.status === st).length} {STATUS_LABEL[st]}
            </span>
          ))}
        </span>
      </div>

      <div className="grid">
        {kpis.map((k) => (
          <div key={k.def.id} className={`card kpi status-${k.status}`}>
            <div className="kpi-head">
              <span className="kpi-code">{k.def.code}</span>
              <span className={`status-text st-${k.status}`}>{STATUS_LABEL[k.status]}</span>
            </div>
            <h3>{k.def.name}</h3>
            <div className={`kpi-value${/%$/.test(k.display) ? "" : " is-text"}`}>{k.display}</div>
            <p className="kpi-target">
              Target {k.def.target} · {k.period.label}
            </p>
            <p className="kpi-detail">{k.detail}</p>
          </div>
        ))}
      </div>

      <section className="card">
        <h3>CSAT per klien · {kpis[0].period.label}</h3>
        <table>
          <thead>
            <tr>
              <th>Klien</th>
              <th>Rata-rata</th>
              <th>Respons</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {csat.map((r) => (
              <tr key={r.client.id}>
                <td>{r.client.name}</td>
                <td className={r.average !== null && r.average < 8 ? "text-danger" : ""}>
                  {r.average === null ? "—" : r.average.toFixed(2).replace(".", ",")}
                </td>
                <td>{r.responses}</td>
                <td>
                  <span className={`pill pill-${r.status}`}>{STATUS_LABEL[r.status]}</span>
                </td>
              </tr>
            ))}
            {csat.length === 0 && (
              <tr>
                <td colSpan={4} className="muted">
                  Belum ada klien aktif.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>

      <section className="card">
        <h3>Entri progres · {formatMonth(month)}</h3>
        {error && <p className="error">{error}</p>}
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Tanggal kejadian</th>
                <th>Klien / Project</th>
                <th>KPI</th>
                <th>Jenis</th>
                <th>Nilai</th>
                <th>Status</th>
                {isAdmin && <th>Diinput oleh (PMO)</th>}
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {monthEntries.map((e) => {
                const mine = e.created_by === data.me.id;
                const busy = busyId === e.id;
                return (
                  <tr key={e.id}>
                    <td>
                      {formatDate(e.event_date)}
                      <div className="muted small">input {formatDate(e.created_at)}</div>
                    </td>
                    <td>
                      {clientName.get(e.client_id) ?? "—"}
                      {e.project_id && <div className="muted small">{projectName.get(e.project_id)}</div>}
                    </td>
                    <td className="nowrap">{kpiById(e.kpi_definition_id)?.code}</td>
                    <td>{eventTypeLabel(e.event_type)}</td>
                    <td>
                      {[e.value_numeric, e.value_text].filter((v) => v !== null && v !== "").join(" · ") || "—"}
                      {e.evidence_url && (
                        <div className="small">
                          <a href={e.evidence_url} target="_blank" rel="noreferrer">
                            Bukti
                          </a>
                        </div>
                      )}
                    </td>
                    <td>
                      <span className={`pill entry-${e.status}`}>{ENTRY_STATUS_LABEL[e.status]}</span>
                    </td>
                    {isAdmin && <td>{userName.get(e.created_by) ?? "—"}</td>}
                    <td>
                      <div className="actions">
                      {isAdmin && e.status === "submitted" && (
                        <>
                          <button disabled={busy} onClick={() => changeStatus(e, "verified")}>
                            Verifikasi
                          </button>
                          <button disabled={busy} className="secondary" onClick={() => changeStatus(e, "rejected")}>
                            Tolak
                          </button>
                        </>
                      )}
                      {mine && e.status === "draft" && (
                        <>
                          <button disabled={busy} onClick={() => changeStatus(e, "submitted")}>
                            Submit
                          </button>
                          <button disabled={busy} className="secondary" onClick={() => deleteDraft(e)}>
                            Hapus
                          </button>
                        </>
                      )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {monthEntries.length === 0 && (
                <tr>
                  <td colSpan={isAdmin ? 8 : 7} className="muted">
                    Belum ada entri di bulan ini.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
