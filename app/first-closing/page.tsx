"use client";

import { IconDown, IconUp, IconX } from "@/components/icons";
import { useState } from "react";
import AppShell from "@/components/AppShell";
import { BackupTag, Pill } from "@/components/ui";
import { addMonths, formatMonth, formatRupiah, monthOf, todayWIB } from "@/lib/dates";
import { canEditClient, getSupabase, isBackupClient, isManager, myClients, type AppData, type CostItem, type FirstClosing } from "@/lib/supabase";

export default function FirstClosingPage() {
  return <AppShell>{(data, reload) => <FirstClosingView data={data} reload={reload} />}</AppShell>;
}

const gpm = (fc: Pick<FirstClosing, "gross_revenue" | "gross_margin"> | undefined) =>
  fc && fc.gross_revenue && fc.gross_margin !== null ? (fc.gross_margin / fc.gross_revenue) * 100 : null;
const totalCost = (fc: Pick<FirstClosing, "cost_breakdown"> | undefined) =>
  (fc?.cost_breakdown ?? []).reduce((a, c) => a + (Number(c.amount) || 0), 0);
const fmtPct = (v: number | null) => (v === null ? "—" : `${v.toFixed(1).replace(".", ",")}%`);

function Delta({ cur, prev, pct = false }: { cur: number | null; prev: number | null; pct?: boolean }) {
  if (cur === null || prev === null) return <span className="muted">—</span>;
  const d = cur - prev;
  if (Math.abs(d) < 1e-9) return <span className="muted">tetap</span>;
  const text = pct ? `${d > 0 ? "+" : ""}${d.toFixed(1).replace(".", ",")} pp` : `${d > 0 ? "+" : "−"}${formatRupiah(Math.abs(d))}`;
  return <span className={`delta ${d > 0 ? "success" : "text-danger"}`}>{d > 0 ? <IconUp size={14} /> : <IconDown size={14} />} {text}</span>;
}

function FirstClosingView({ data, reload }: { data: AppData; reload: () => Promise<void> }) {
  const today = todayWIB();
  const clients = myClients(data, today);
  const [month, setMonth] = useState(monthOf(today));
  const [editClient, setEditClient] = useState<string | null>(null);
  const prevMonth = addMonths(month, -1);
  const monthOptions = Array.from({ length: 12 }, (_, i) => addMonths(monthOf(today), 1 - i));
  const find = (cid: string, m: string) => data.v2.firstClosings.find((f) => f.client_id === cid && f.period_month === m);

  const totals = (m: string) => {
    const rows = clients.map((c) => find(c.id, m)).filter((x): x is FirstClosing => Boolean(x));
    const rev = rows.reduce((a, r) => a + (r.gross_revenue ?? 0), 0);
    const mar = rows.reduce((a, r) => a + (r.gross_margin ?? 0), 0);
    const fc = rows.reduce((a, r) => a + (r.annual_forecast ?? 0), 0);
    return { rev, mar, fc, gpm: rev ? (mar / rev) * 100 : null, count: rows.length };
  };
  const cur = totals(month);
  const prev = totals(prevMonth);

  return (
    <div className="stack">
      <section className="card">
        <div className="toolbar">
          <div>
            <h2>First Closing</h2>
            <p className="muted small">
              Gross Revenue, Gross Margin, %GPM, breakdown cost, dan forecast tahunan per klien. Perbandingan dengan{" "}
              {formatMonth(prevMonth)} dihitung otomatis; jika berubah, penjelasan wajib diisi sebelum submit.
            </p>
          </div>
          <select value={month} onChange={(e) => { setMonth(e.target.value); setEditClient(null); }} aria-label="Bulan">
            {monthOptions.map((m) => (
              <option key={m} value={m}>
                {formatMonth(m)}
              </option>
            ))}
          </select>
        </div>
        <div className="grid">
          <Stat label="Gross Revenue" value={formatRupiah(cur.rev)} delta={<Delta cur={cur.rev} prev={prev.count ? prev.rev : null} />} />
          <Stat label="Gross Margin" value={formatRupiah(cur.mar)} delta={<Delta cur={cur.mar} prev={prev.count ? prev.mar : null} />} />
          <Stat label="%GPM" value={fmtPct(cur.gpm)} delta={<Delta cur={cur.gpm} prev={prev.gpm} pct />} />
          <Stat label="Forecast tahunan" value={formatRupiah(cur.fc)} delta={<Delta cur={cur.fc} prev={prev.count ? prev.fc : null} />} />
        </div>
      </section>

      {editClient && canEditClient(data, editClient, today) && (
        <ClosingForm
          key={`${editClient}-${month}`}
          clientName={clients.find((c) => c.id === editClient)?.name ?? ""}
          clientId={editClient}
          month={month}
          current={find(editClient, month)}
          previous={find(editClient, prevMonth)}
          canDelete={isManager(data.me) || find(editClient, month)?.created_by === data.me.id}
          onClose={() => setEditClient(null)}
          onSaved={async () => {
            setEditClient(null);
            await reload();
          }}
        />
      )}

      <section className="card">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Klien</th>
                <th>Revenue</th>
                <th>Margin</th>
                <th>%GPM</th>
                <th>Total cost</th>
                <th>Forecast</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {clients.map((c) => {
                const fc = find(c.id, month);
                const pv = find(c.id, prevMonth);
                return (
                  <tr key={c.id}>
                    <td>
                      {c.name} <BackupTag show={isBackupClient(data, c.id, today)} />
                    </td>
                    <td className="nowrap">
                      {formatRupiah(fc?.gross_revenue)}
                      <div className="small"><Delta cur={fc?.gross_revenue ?? null} prev={pv?.gross_revenue ?? null} /></div>
                    </td>
                    <td className="nowrap">
                      {formatRupiah(fc?.gross_margin)}
                      <div className="small"><Delta cur={fc?.gross_margin ?? null} prev={pv?.gross_margin ?? null} /></div>
                    </td>
                    <td className="nowrap">
                      {fmtPct(gpm(fc))}
                      <div className="small"><Delta cur={gpm(fc)} prev={gpm(pv)} pct /></div>
                    </td>
                    <td className="nowrap">
                      {fc ? formatRupiah(totalCost(fc)) : "—"}
                      <div className="small"><Delta cur={fc ? totalCost(fc) : null} prev={pv ? totalCost(pv) : null} /></div>
                    </td>
                    <td className="nowrap">
                      {formatRupiah(fc?.annual_forecast)}
                      <div className="small"><Delta cur={fc?.annual_forecast ?? null} prev={pv?.annual_forecast ?? null} /></div>
                    </td>
                    <td>
                      {!fc ? <Pill tone="grey">Belum diisi</Pill> : fc.status === "submitted" ? <Pill tone="green">Submitted</Pill> : <Pill tone="amber">Draft</Pill>}
                    </td>
                    <td>
                      {canEditClient(data, c.id, today) ? (
                        <button className="secondary small-btn" onClick={() => setEditClient(c.id)}>
                          {fc ? "Edit" : "Isi"}
                        </button>
                      ) : (
                        <span className="muted small">Read-only</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function Stat({ label, value, delta }: { label: string; value: string; delta: React.ReactNode }) {
  return (
    <div className="card stat">
      <span className="muted small">{label}</span>
      <strong>{value}</strong>
      <span className="small">{delta} vs bulan lalu</span>
    </div>
  );
}

const numOrNull = (s: string) => (s.trim() === "" ? null : Number(s));

function ClosingForm({
  clientId,
  clientName,
  month,
  current,
  previous,
  canDelete,
  onClose,
  onSaved,
}: {
  clientId: string;
  clientName: string;
  month: string;
  current: FirstClosing | undefined;
  previous: FirstClosing | undefined;
  canDelete: boolean;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [revenue, setRevenue] = useState(current?.gross_revenue?.toString() ?? "");
  const [margin, setMargin] = useState(current?.gross_margin?.toString() ?? "");
  const [forecast, setForecast] = useState(current?.annual_forecast?.toString() ?? "");
  const [costs, setCosts] = useState<{ label: string; amount: string }[]>(
    (current?.cost_breakdown ?? previous?.cost_breakdown.map((c) => ({ ...c, amount: 0 })) ?? [
      { label: "Gaji & tunjangan worker", amount: 0 },
      { label: "BPJS", amount: 0 },
      { label: "Lainnya", amount: 0 },
    ]).map((c) => ({ label: c.label, amount: c.amount ? String(c.amount) : "" })),
  );
  const [explainRevenue, setExplainRevenue] = useState(current?.explain_revenue ?? "");
  const [explainMargin, setExplainMargin] = useState(current?.explain_margin ?? "");
  const [explainGpm, setExplainGpm] = useState(current?.explain_gpm ?? "");
  const [notes, setNotes] = useState(current?.notes ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const rev = numOrNull(revenue);
  const mar = numOrNull(margin);
  const curGpm = rev && mar !== null ? (mar / rev) * 100 : null;
  const prevGpm = gpm(previous);
  const changed = (a: number | null, b: number | null | undefined, eps = 0.5) => a !== null && b !== null && b !== undefined && Math.abs(a - b) > eps;
  const needRevenue = changed(rev, previous?.gross_revenue);
  const needMargin = changed(mar, previous?.gross_margin);
  const needGpm = changed(curGpm, prevGpm, 0.05);
  const direction = (a: number | null, b: number | null | undefined) => (a !== null && b !== null && b !== undefined ? (a > b ? "naik" : "turun") : "");

  async function save(status: "draft" | "submitted") {
    setError(null);
    if (status === "submitted") {
      if (rev === null || mar === null) return setError("Isi Gross Revenue dan Gross Margin sebelum submit.");
      if (needRevenue && !explainRevenue.trim()) return setError(`Jelaskan kenapa revenue ${direction(rev, previous?.gross_revenue)}.`);
      if (needMargin && !explainMargin.trim()) return setError(`Jelaskan kenapa margin ${direction(mar, previous?.gross_margin)}.`);
      if (needGpm && !explainGpm.trim()) return setError(`Jelaskan kenapa %GPM ${direction(curGpm, prevGpm)}.`);
    }
    const cost_breakdown: CostItem[] = costs
      .filter((c) => c.label.trim() || c.amount.trim())
      .map((c) => ({ label: c.label.trim() || "Lainnya", amount: Number(c.amount) || 0 }));
    setBusy(true);
    const { error } = await getSupabase()
      .from("first_closings")
      .upsert(
        {
          client_id: clientId,
          period_month: month,
          gross_revenue: rev,
          gross_margin: mar,
          annual_forecast: numOrNull(forecast),
          cost_breakdown,
          explain_revenue: explainRevenue || null,
          explain_margin: explainMargin || null,
          explain_gpm: explainGpm || null,
          notes: notes || null,
          status,
        },
        { onConflict: "client_id,period_month" },
      );
    setBusy(false);
    if (error) setError(error.message);
    else await onSaved();
  }

  async function remove() {
    if (!current || !window.confirm("Hapus first closing ini?")) return;
    const { error } = await getSupabase().from("first_closings").delete().eq("id", current.id);
    if (error) setError(error.message);
    else await onSaved();
  }

  return (
    <section className="card form-card">
      <h3>
        First Closing {clientName} · {formatMonth(month)}
      </h3>
      <div className="form-grid">
        <label>
          <span>Gross Revenue (Rp)</span>
          <input type="number" value={revenue} onChange={(e) => setRevenue(e.target.value)} />
          {previous && <span className="muted small">Bulan lalu {formatRupiah(previous.gross_revenue)}</span>}
        </label>
        <label>
          <span>Gross Margin (Rp)</span>
          <input type="number" value={margin} onChange={(e) => setMargin(e.target.value)} />
          {previous && <span className="muted small">Bulan lalu {formatRupiah(previous.gross_margin)}</span>}
        </label>
        <label>
          <span>%GPM (otomatis)</span>
          <input value={fmtPct(curGpm)} readOnly />
          {previous && <span className="muted small">Bulan lalu {fmtPct(prevGpm)}</span>}
        </label>
        <label>
          <span>Forecast tahunan (Rp)</span>
          <input type="number" value={forecast} onChange={(e) => setForecast(e.target.value)} />
          {previous && <span className="muted small">Bulan lalu {formatRupiah(previous.annual_forecast)}</span>}
        </label>
        <div className="wide">
          <strong className="small">Breakdown cost</strong>
          {costs.map((c, i) => (
            <div key={i} className="actions cost-row">
              <input placeholder="Komponen cost" value={c.label} onChange={(e) => setCosts(costs.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
              <input type="number" placeholder="Rp" value={c.amount} onChange={(e) => setCosts(costs.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))} />
              <button type="button" className="ghost icon-btn" aria-label="Hapus komponen cost" onClick={() => setCosts(costs.filter((_, j) => j !== i))}>
                <IconX />
              </button>
            </div>
          ))}
          <button type="button" className="secondary small-btn" onClick={() => setCosts([...costs, { label: "", amount: "" }])}>
            + Komponen cost
          </button>
          <p className="muted small">Total cost: {formatRupiah(costs.reduce((a, c) => a + (Number(c.amount) || 0), 0))}</p>
        </div>
        <label className="wide">
          <span>Kenapa revenue {direction(rev, previous?.gross_revenue) || "naik/turun"}?{needRevenue ? " *" : ""}</span>
          <textarea rows={2} value={explainRevenue} onChange={(e) => setExplainRevenue(e.target.value)} />
        </label>
        <label className="wide">
          <span>Kenapa margin {direction(mar, previous?.gross_margin) || "naik/turun"}?{needMargin ? " *" : ""}</span>
          <textarea rows={2} value={explainMargin} onChange={(e) => setExplainMargin(e.target.value)} />
        </label>
        <label className="wide">
          <span>Kenapa %GPM {direction(curGpm, prevGpm) || "naik/turun"}?{needGpm ? " *" : ""}</span>
          <textarea rows={2} value={explainGpm} onChange={(e) => setExplainGpm(e.target.value)} />
        </label>
        <label className="wide">
          <span>Catatan</span>
          <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </label>
      </div>
      {error && <p className="error">{error}</p>}
      <div className="actions">
        <button onClick={() => save("submitted")} disabled={busy}>
          Submit
        </button>
        <button className="secondary" onClick={() => save("draft")} disabled={busy}>
          Simpan draft
        </button>
        <button className="secondary" onClick={onClose} disabled={busy}>
          Batal
        </button>
        {current && canDelete && (
          <button className="danger" onClick={remove} disabled={busy}>
            Hapus
          </button>
        )}
      </div>
    </section>
  );
}
