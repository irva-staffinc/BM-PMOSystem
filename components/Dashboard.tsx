"use client";

import { useMemo, useState } from "react";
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
  monthPeriod,
  todayWIB,
  type KpiResult,
  type Status,
} from "@/lib/kpi";
import { capitalMultiplier, fulfillmentRates } from "@/lib/v2";
import { BarList, Meter, Sparkline, StatusBar, StatusColumns, STATUS_ORDER, type BarRow } from "./charts";

/** Target numerik untuk meter (persen). KPI-06 targetnya ≥ 90%, sisanya 100%. */
const METER_TARGET: Record<number, number> = { 6: 90 };
const TREND_MONTHS = 6;

type ClientView = "csat" | "invoice" | "fulfillment";
const CLIENT_VIEW_LABEL: Record<ClientView, string> = {
  csat: "CSAT (KPI-01)",
  invoice: "Invoice on time (KPI-05)",
  fulfillment: "Fulfillment (KPI-06)",
};

function countStatus(kpis: KpiResult[]): Record<Status, number> {
  const c = { on_track: 0, at_risk: 0, off_track: 0, na: 0 } as Record<Status, number>;
  for (const k of kpis) c[k.status]++;
  return c;
}

function shortMonth(m: string) {
  return formatMonth(m).replace(/^(\S{3})\S*\s\d{2}(\d{2})$/, "$1 '$2");
}

const pctText = (v: number | null) => (v === null ? "—" : `${Math.round(v)}%`);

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
  const [clientView, setClientView] = useState<ClientView>("csat");

  const isAdmin = isManager(data.me);
  const input = { month, today, clients: data.clients, projects: data.projects, entries: data.entries, v2: data.v2 };
  const kpis = computeKpis(input);
  const overall = rollup(kpis.map((k) => k.status));
  const csat = csatByClient(input);
  const flags = pulseFlags(input);
  const countdown = mbrCountdown(today);

  // Tren: hitung ulang KPI untuk beberapa bulan sebelum periode yang dilihat (data asli, bukan simulasi).
  const trend = useMemo(() => {
    const months = Array.from({ length: TREND_MONTHS }, (_, i) => addMonths(month, i - TREND_MONTHS + 1));
    return months.map((m) => ({
      month: m,
      kpis: computeKpis({ month: m, today, clients: data.clients, projects: data.projects, entries: data.entries, v2: data.v2 }),
    }));
  }, [month, today, data]);

  const activeClients = data.clients.filter((c) => c.status === "active");
  const evalDate = monthPeriod(month, today).evalDate;
  const clientRows: Record<ClientView, BarRow[]> = {
    csat: csat.map((r) => ({
      id: r.client.id,
      name: r.client.name,
      value: r.average,
      display: r.average === null ? "—" : r.average.toFixed(1).replace(".", ","),
      status: r.average === null ? "na" : r.status,
      note: `${r.responses} respons`,
    })),
    invoice: capitalMultiplier(data.v2, activeClients, month, today)
      .filter((r) => r.invoices > 0)
      .map((r) => ({
        id: r.client.id,
        name: r.client.name,
        value: r.value,
        display: pctText(r.value),
        status: r.value === null ? "na" : r.value >= 100 ? "on_track" : r.value >= 90 ? "at_risk" : "off_track",
        note: `${r.onTime} on time, ${r.late} terlambat, ${r.pending} berjalan`,
      })),
    fulfillment: fulfillmentRates(data.v2, activeClients, month, evalDate)
      .filter((r) => r.requested > 0)
      .map((r) => ({
        id: r.client.id,
        name: r.client.name,
        value: r.value,
        display: pctText(r.value),
        status: r.value === null ? "na" : r.value >= 90 ? "on_track" : r.value >= 80 ? "at_risk" : "off_track",
        note: `${r.filled}/${r.requested} posisi terisi`,
      })),
  };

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
        <div className="overall-main">
          <span>Status keseluruhan · {formatMonth(month)}</span>
          <strong>{STATUS_LABEL[overall]}</strong>
        </div>
        <StatusBar counts={countStatus(kpis)} labels={STATUS_LABEL} />
      </div>

      <div className="chart-row">
        <section className="card chart-card">
          <div className="chart-head">
            <div>
              <h3>Tren status KPI</h3>
              <p className="muted small">
                Jumlah KPI per status, {TREND_MONTHS} bulan sampai {formatMonth(month)}
              </p>
            </div>
          </div>
          <StatusColumns
            labels={STATUS_LABEL}
            columns={trend.map((t) => ({ label: shortMonth(t.month), counts: countStatus(t.kpis), current: t.month === month }))}
          />
          <ul className="legend">
            {STATUS_ORDER.map((st) => (
              <li key={st}>
                <span className={`key key-${st}`} /> {STATUS_LABEL[st]}
              </li>
            ))}
          </ul>
        </section>

        <section className="card chart-card">
          <div className="chart-head">
            <div>
              <h3>Per klien</h3>
              <p className="muted small">
                {clientView === "csat" ? kpis[0].period.label : formatMonth(month)} · diurutkan dari tertinggi
              </p>
            </div>
            <div className="seg-switch" role="tablist" aria-label="Metrik per klien">
              {(Object.keys(CLIENT_VIEW_LABEL) as ClientView[]).map((v) => (
                <button
                  key={v}
                  role="tab"
                  aria-selected={clientView === v}
                  className={clientView === v ? "active" : ""}
                  onClick={() => setClientView(v)}
                >
                  {CLIENT_VIEW_LABEL[v].replace(/ \(.*\)$/, "")}
                </button>
              ))}
            </div>
          </div>
          {clientView === "csat" && (
            <BarList rows={clientRows.csat} max={10} target={8} targetLabel="Target CSAT ≥ 8,0 (skala 10)" empty="Belum ada klien aktif." />
          )}
          {clientView === "invoice" && (
            <BarList
              rows={clientRows.invoice}
              max={100}
              target={100}
              targetLabel="Target 100% invoice on time"
              empty="Belum ada invoice di bulan ini."
            />
          )}
          {clientView === "fulfillment" && (
            <BarList
              rows={clientRows.fulfillment}
              max={100}
              target={90}
              targetLabel="Target fulfillment ≥ 90%"
              empty="Belum ada posisi dengan needed-by di bulan ini."
            />
          )}
        </section>
      </div>

      <div className="grid">
        {kpis.map((k) => (
          <div key={k.def.id} className={`card kpi status-${k.status}`}>
            <div className="kpi-head">
              <span className="kpi-code">{k.def.code}</span>
              <span className={`status-text st-${k.status}`}>{STATUS_LABEL[k.status]}</span>
            </div>
            <h3>{k.def.name}</h3>
            <div className="kpi-figure">
              <div className={`kpi-value${/%$/.test(k.display) ? "" : " is-text"}`}>{k.display}</div>
              <Sparkline
                name={k.def.code}
                points={trend.map((t) => {
                  const r = t.kpis.find((x) => x.def.id === k.def.id);
                  const pct = r && /%$/.test(r.display) ? r.value : null;
                  return { label: shortMonth(t.month), value: pct, display: r ? r.display : "—" };
                })}
              />
            </div>
            {k.value !== null && /%$/.test(k.display) && (
              <Meter
                value={k.value}
                target={METER_TARGET[k.def.id] ?? 100}
                status={k.status}
                label={`${k.def.code} ${k.display} dari target ${k.def.target}`}
              />
            )}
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
