"use client";

import { IconAlert } from "@/components/icons";
import { useState } from "react";
import AppShell from "@/components/AppShell";
import { BackupTag, ClientFilter, DropFileButton, FileLink, Pill, RecordForm, useEditor, type Field } from "@/components/ui";
import { addMonths, diffDays, formatDate, formatMonth, formatRupiah, monthOf, todayWIB } from "@/lib/dates";
import { canEditClient, editableClients, getSupabase, isBackupClient, isManager, myClients, type AppData, type Invoice, type PaymentStatus } from "@/lib/supabase";
import {
  PAYMENT_STATUS_LABEL,
  capitalMultiplier,
  dailyDisbursement,
  evaluateInvoice,
  fridayChecklist,
  weekCycle,
} from "@/lib/v2";

const STATUS_TONE: Record<PaymentStatus, "grey" | "amber" | "blue" | "green" | "red"> = {
  belum_kirim: "grey",
  menunggu_bast_gr: "amber",
  menunggu_pembayaran: "blue",
  sudah_dibayar: "green",
  overdue: "red",
};

const INVOICE_FIELDS: Field[] = [
  { key: "client_id", label: "Klien", type: "client", required: true },
  { key: "project_id", label: "Project", type: "project" },
  { key: "invoice_period", label: "Periode Invoice", type: "month", required: true },
  { key: "invoice_number", label: "No. Invoice", type: "text" },
  { key: "payroll_date", label: "Tanggal Gajian", type: "date" },
  { key: "invoice_sent_date", label: "Tanggal Invoice Dikirim", type: "date" },
  { key: "po_received", label: "PO sudah turun", type: "bool" },
  { key: "po_date", label: "Tanggal PO", type: "date", showIf: (v) => Boolean(v.po_received) },
  { key: "due_date", label: "Due Date", type: "date" },
  {
    key: "payment_status",
    label: "Status Pembayaran",
    type: "select",
    required: true,
    options: (Object.keys(PAYMENT_STATUS_LABEL) as PaymentStatus[]).map((k) => ({ value: k, label: PAYMENT_STATUS_LABEL[k] })),
  },
  { key: "amount", label: "Nominal Invoice (Rp)", type: "number" },
  { key: "est_disbursement_date", label: "Estimasi Tanggal Disbursement", type: "date" },
  { key: "est_disbursement_amount", label: "Estimasi Nominal Disbursement (Rp)", type: "number" },
  { key: "paid_date", label: "Tanggal Dibayar (Aktual)", type: "date", showIf: (v) => v.payment_status === "sudah_dibayar" },
  { key: "paid_amount", label: "Nominal Dibayar (Aktual)", type: "number", showIf: (v) => v.payment_status === "sudah_dibayar" },
  { key: "bast_file", label: "Evidence BAST", type: "file", folder: "invoice", accept: ".pdf,image/*" },
  { key: "gr_file", label: "Evidence GR", type: "file", folder: "invoice", accept: ".pdf,image/*" },
  { key: "invoice_file", label: "File Invoice", type: "file", folder: "invoice", accept: ".pdf,image/*" },
  { key: "notes", label: "Catatan", type: "textarea" },
];

export default function InvoiceTrackerPage() {
  return <AppShell>{(data, reload) => <InvoiceTracker data={data} reload={reload} />}</AppShell>;
}

function InvoiceTracker({ data, reload }: { data: AppData; reload: () => Promise<void> }) {
  const today = todayWIB();
  const cycle = weekCycle(today);
  const clients = myClients(data, today);
  const editable = editableClients(data, today);
  const canEdit = (cid: string) => canEditClient(data, cid, today);
  const [clientId, setClientId] = useState("");
  const [month, setMonth] = useState("");
  /** Periode Capital Multiplier: filter periode, atau default bulan lalu (invoice gajian bulan lalu sedang ditagih). */
  const cmMonth = month || addMonths(monthOf(today), -1);
  const [trickyOnly, setTrickyOnly] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const editor = useEditor();
  const manager = isManager(data.me);
  const clientById = new Map(data.clients.map((c) => [c.id, c]));

  const shownClients = clients.filter((c) => (!clientId || c.id === clientId) && (!trickyOnly || c.requires_bast_gr));
  const shownIds = new Set(shownClients.map((c) => c.id));
  const invoices = data.v2.invoices
    .filter((i) => shownIds.has(i.client_id) && (month === "" || i.invoice_period === month))
    .sort((a, b) => b.invoice_period.localeCompare(a.invoice_period));
  const cm = capitalMultiplier(data.v2, shownClients, cmMonth, today);
  const daily = dailyDisbursement(invoices);
  const drops = data.v2.invoiceUpdates.filter((u) => u.kind === "file_drop" && shownIds.has(u.client_id)).slice(0, 10);
  const monthOptions = Array.from({ length: 12 }, (_, i) => addMonths(monthOf(today), 1 - i));

  async function logUpdate(cid: string, kind: "weekly" | "file_drop", filePath?: string) {
    const { error } = await getSupabase()
      .from("invoice_tracker_updates")
      .insert({ client_id: cid, kind, file_path: filePath ?? null, note: kind === "weekly" ? "Update Jumat: tidak ada perubahan" : "Drop file Invoice Tracker" });
    if (error) throw new Error(error.message);
    await reload();
  }

  return (
    <div className="stack">
      <section className="card">
        <div className="toolbar">
          <div>
            <h2>Invoice Tracker</h2>
            <p className="muted small">
              Update setiap Jumat ({formatDate(cycle.friday)}) · dipresentasikan Senin {formatDate(cycle.meeting)}.
              Data diinput di dashboard ini; file Excel/PDF hanya sebagai lampiran.
            </p>
          </div>
          <div className="actions">
            <button
              disabled={editable.length === 0}
              onClick={() => editor.open("new", { client_id: (clientId && canEdit(clientId) ? clientId : editable[0]?.id) || "", invoice_period: month || addMonths(monthOf(today), -1), payment_status: "belum_kirim", po_received: false })}
            >
              + Invoice
            </button>
            {(!clientId || canEdit(clientId)) && (
            <DropFileButton
              clientId={clientId || null}
              folder="invoice-tracker"
              accept=".xlsx,.xls,.csv,.pdf"
              label={clientId ? "Drop File Invoice Tracker" : "Drop File (pilih klien)"}
              onUploaded={(path) => logUpdate(clientId, "file_drop", path)}
            />
            )}
          </div>
        </div>
        <div className="actions filters">
          <ClientFilter clients={clients} value={clientId} onChange={setClientId} />
          <select value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Periode">
            <option value="">Semua periode</option>
            {monthOptions.map((m) => (
              <option key={m} value={m}>
                {formatMonth(m)}
              </option>
            ))}
          </select>
          <label className="inline">
            <input type="checkbox" checked={trickyOnly} onChange={(e) => setTrickyOnly(e.target.checked)} />
            Hanya klien tricky (wajib BAST/GR)
          </label>
        </div>
      </section>

      {editor.editing && (
        <RecordForm
          key={editor.editing.key}
          table="invoices"
          title="Invoice"
          fields={INVOICE_FIELDS}
          initial={editor.editing.initial}
          clients={editable}
          projects={data.projects}
          canDelete={manager || editor.editing.initial.created_by === data.me.id}
          validate={(v) =>
            v.payment_status !== "belum_kirim" && !v.invoice_sent_date ? "Isi Tanggal Invoice Dikirim untuk status ini." : null
          }
          onCancel={editor.close}
          onSaved={async () => {
            editor.close();
            await reload();
          }}
        />
      )}

      <section className="card">
        <h3>Status update Jumat ini</h3>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Klien</th>
                <th>Last Updated</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {shownClients.map((c) => {
                const chk = fridayChecklist(data, c.id, today);
                return (
                  <tr key={c.id}>
                    <td>
                      <strong>{c.name}</strong>
                      {c.requires_bast_gr && <span className="muted small"> · wajib BAST/GR</span>}{" "}
                      <BackupTag show={isBackupClient(data, c.id, today)} />
                    </td>
                    <td>{chk.invoiceLast ? `${formatDate(chk.invoiceLast)} (Jumat ${formatDate(lastFridayOn(chk.invoiceLast))})` : "Belum pernah"}</td>
                    <td>
                      {chk.invoice ? <Pill tone="green">Sudah Update Jumat Ini</Pill> : <Pill tone="red">Belum Update Jumat Ini</Pill>}
                    </td>
                    <td>
                      {!chk.invoice && canEdit(c.id) && (
                        <button className="secondary small-btn" onClick={() => logUpdate(c.id, "weekly").catch((e) => setMsg(String(e)))}>
                          Tandai sudah dicek (tidak ada perubahan)
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {msg && <p className="error">{msg}</p>}
      </section>

      <section className="card">
        <h3>Daftar invoice {month ? formatMonth(month) : ""}</h3>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Klien</th>
                <th>Periode</th>
                <th>Tgl Gajian</th>
                <th>Invoice Dikirim</th>
                <th>PO</th>
                <th>Due Date</th>
                <th>Status</th>
                <th>Nominal</th>
                <th>Evidence</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {invoices.map((inv) => (
                <InvoiceRow
                  key={inv.id}
                  inv={inv}
                  data={data}
                  today={today}
                  onEdit={canEdit(inv.client_id) ? () => editor.open(inv.id, { ...inv }) : null}
                />
              ))}
              {invoices.length === 0 && (
                <tr>
                  <td colSpan={10} className="muted">
                    Belum ada invoice untuk filter ini.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card">
        <h3>Capital Multiplier per klien · periode {formatMonth(cmMonth)}</h3>
        <p className="muted small">
          On time = invoice dikirim ≤ batas hari setelah tanggal gajian (default 3 hari, atur di Klien) dan dibayar ≤ due date.
          Hasilnya otomatis masuk KPI-05 di Dashboard (pilih bulan periode invoice di Dashboard).
        </p>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Klien</th>
                <th>Invoice</th>
                <th>On time</th>
                <th>Terlambat</th>
                <th>Berjalan</th>
                <th>Capital Multiplier</th>
              </tr>
            </thead>
            <tbody>
              {cm.map((r) => (
                <tr key={r.client.id}>
                  <td>
                    {r.client.name}
                    {r.bastPending > 0 && (
                      <div className="warn-text small with-icon"><IconAlert size={14} /> Pending BAST/GR dari klien mempengaruhi capital multiplier</div>
                    )}
                  </td>
                  <td>{r.invoices}</td>
                  <td>{r.onTime}</td>
                  <td>{r.late}</td>
                  <td>{r.pending}</td>
                  <td>
                    {r.value === null ? (
                      <Pill tone="grey">Belum bisa dinilai</Pill>
                    ) : (
                      <Pill tone={r.value >= 100 ? "green" : r.value >= 90 ? "amber" : "red"}>{r.value.toFixed(0)}% on time</Pill>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card">
        <h3>Estimasi Disbursement vs Aktual (harian)</h3>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Tanggal</th>
                <th>Estimasi</th>
                <th>Aktual</th>
                <th>Selisih</th>
              </tr>
            </thead>
            <tbody>
              {daily.map((d) => (
                <tr key={d.date}>
                  <td>{formatDate(d.date)}</td>
                  <td>{formatRupiah(d.est)}</td>
                  <td>{formatRupiah(d.actual)}</td>
                  <td className={d.diff < 0 ? "text-danger" : ""}>{formatRupiah(d.diff)}</td>
                </tr>
              ))}
              {daily.length === 0 && (
                <tr>
                  <td colSpan={4} className="muted">
                    Isi estimasi/aktual disbursement di invoice untuk melihat perbandingan.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card">
        <h3>File Invoice Tracker terakhir</h3>
        {drops.length === 0 ? (
          <p className="muted small">Belum ada file. Pilih klien lalu klik &quot;Drop File Invoice Tracker&quot;.</p>
        ) : (
          <ul className="plain">
            {drops.map((d) => (
              <li key={d.id}>
                {formatDate(d.update_date)} · {clientById.get(d.client_id)?.name} · <FileLink path={d.file_path} label={d.file_path?.split("/").pop()} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/** Jumat terakhir ≤ tanggal (untuk label "Last Updated"). */
function lastFridayOn(date: string): string {
  const wd = new Date(`${date}T00:00:00Z`).getUTCDay();
  const back = (wd - 5 + 7) % 7;
  const t = new Date(`${date}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() - back);
  return t.toISOString().slice(0, 10);
}

function InvoiceRow({ inv, data, today, onEdit }: { inv: Invoice; data: AppData; today: string; onEdit: (() => void) | null }) {
  const client = data.clients.find((c) => c.id === inv.client_id);
  const e = evaluateInvoice(inv, client, today);
  return (
    <tr className={e.status === "overdue" ? "row-red" : e.bastWarning ? "row-amber" : ""}>
      <td>
        <strong>{client?.name}</strong>
        {inv.invoice_number && <div className="muted small">{inv.invoice_number}</div>}
      </td>
      <td className="nowrap">{formatMonth(inv.invoice_period)}</td>
      <td className="nowrap">{inv.payroll_date ? formatDate(inv.payroll_date) : "—"}</td>
      <td className="nowrap">
        {inv.invoice_sent_date ? formatDate(inv.invoice_sent_date) : "—"}
        {e.sendLagDays !== null && (
          <div className={`small ${e.sentOnTime ? "muted" : "text-danger"}`}>selisih {e.sendLagDays} hari</div>
        )}
        {e.sentOnTime === false && e.sendLagDays === null && <div className="small text-danger">terlambat kirim</div>}
      </td>
      <td>{inv.po_received ? "Ya" : "Tidak"}</td>
      <td className="nowrap">
        {inv.due_date ? formatDate(inv.due_date) : "—"}
        {inv.due_date && <div className={`small ${e.pastDue ? "text-danger" : "muted"}`}>Past due: {e.pastDue ? "Ya" : "Tidak"}</div>}
      </td>
      <td>
        <Pill tone={STATUS_TONE[e.status]}>{PAYMENT_STATUS_LABEL[e.status]}</Pill>
        {e.daysWaiting !== null && <div className="muted small">{e.daysWaiting} hari di status ini</div>}
        {e.bastWarning && <div className="warn-box small with-icon"><IconAlert size={14} /> Pending klien, capital multiplier akan mundur</div>}
      </td>
      <td className="nowrap">
        {formatRupiah(inv.amount)}
        {inv.paid_amount !== null && <div className="muted small">dibayar {formatRupiah(inv.paid_amount)}</div>}
        {e.disbursementDiff !== null && e.disbursementDiff !== 0 && (
          <div className="small text-danger">selisih est. {formatRupiah(e.disbursementDiff)}</div>
        )}
      </td>
      <td className="small">
        <div>BAST: <FileLink path={inv.bast_file} /></div>
        <div>GR: <FileLink path={inv.gr_file} /></div>
        <div>Invoice: <FileLink path={inv.invoice_file} /></div>
      </td>
      <td>
        {onEdit ? (
          <button className="secondary small-btn" onClick={onEdit}>
            Edit
          </button>
        ) : (
          <span className="muted small">Read-only</span>
        )}
        <div className="muted small">upd {diffDays(inv.updated_at.slice(0, 10), today)} hr lalu</div>
      </td>
    </tr>
  );
}
