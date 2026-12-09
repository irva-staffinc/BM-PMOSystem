"use client";

import { useState } from "react";
import AppShell from "@/components/AppShell";
import { BackupTag, ClientFilter, FileLink, Pill, RecordForm, useEditor, type Field } from "@/components/ui";
import { STATUS_LABEL, computeKpis } from "@/lib/kpi";
import { addMonths, dayOf, formatDate, formatMonth, lastDayOfMonth, monthOf, todayWIB } from "@/lib/dates";
import { canEditClient, editableClients, getSupabase, isBackupClient, isManager, myClients, type AppData, type Client } from "@/lib/supabase";
import {
  MBR_TYPE_LABEL,
  PAYMENT_STATUS_LABEL,
  RAG_LABEL,
  capitalMultiplier,
  evaluateInvoice,
  fulfillmentRates,
  mbrRequirements,
  type MbrRequirement,
} from "@/lib/v2";

const MBR_FIELDS: Field[] = [
  { key: "client_id", label: "Klien", type: "client", required: true },
  { key: "period_month", label: "Bulan laporan", type: "month", required: true },
  { key: "mbr_type", label: "Tipe", type: "select", required: true, options: [
    { value: "reguler", label: "Reguler" }, { value: "ps", label: "PS" }, { value: "proman", label: "Proman" },
  ] },
  { key: "due_date", label: "Batas kirim", type: "date", required: true },
  { key: "method", label: "Metode", type: "select", required: true, options: [
    { value: "online", label: "Online" }, { value: "offline", label: "Offline" },
  ] },
  { key: "summary", label: "Draft ringkasan (otomatis, boleh diedit)", type: "textarea", wide: true },
  { key: "kendala", label: "Kendala", type: "textarea" },
  { key: "action_plan", label: "Action Plan", type: "textarea" },
  { key: "status", label: "Status", type: "select", required: true, options: [
    { value: "draft", label: "Draft" }, { value: "siap_kirim", label: "Siap Kirim" }, { value: "terkirim", label: "Terkirim" },
  ] },
  { key: "sent_date", label: "Tanggal Kirim", type: "date", showIf: (v) => v.status === "terkirim" },
  { key: "file_path", label: "File MBR", type: "file", folder: "mbr", accept: ".pdf,.pptx,.docx" },
];

export default function MbrPage() {
  return <AppShell>{(data, reload) => <Mbr data={data} reload={reload} />}</AppShell>;
}

/** Ringkasan MBR otomatis dari Control Tower + Invoice + Fulfillment + KPI. */
function compileMbrDraft(data: AppData, client: Client, month: string, today: string): { summary: string; kendala: string; actionPlan: string } {
  const evalDate = lastDayOfMonth(month) < today ? lastDayOfMonth(month) : today;
  const kpis = computeKpis({
    month,
    today: evalDate,
    clients: [client],
    projects: data.projects.filter((p) => p.client_id === client.id),
    entries: data.entries.filter((e) => e.client_id === client.id),
    v2: data.v2,
  });
  const invoices = data.v2.invoices.filter((i) => i.client_id === client.id && i.invoice_period === month);
  const cm = capitalMultiplier(data.v2, [client], month, today)[0];
  const fr = fulfillmentRates(data.v2, [client], month, evalDate)[0];
  const ct = data.v2.controlTower
    .filter((i) => i.client_id === client.id && i.meeting_date <= addMonths(month, 1) + "-08")
    .sort((a, b) => b.meeting_date.localeCompare(a.meeting_date))[0];
  const projectKpis = data.v2.projectKpis.filter((k) => k.client_id === client.id && k.period === month);

  const lines: string[] = [];
  lines.push(`MBR ${client.name} — ${formatMonth(month)}`);
  lines.push("");
  lines.push("1. Status umum (Control Tower)");
  lines.push(ct ? `   RAG ${RAG_LABEL[ct.rag]} (meeting ${formatDate(ct.meeting_date)})` : "   Belum ada catatan Control Tower.");
  if (projectKpis.length) {
    lines.push("");
    lines.push("2. KPI Project");
    for (const k of projectKpis) lines.push(`   - ${k.name}: ${k.actual_value ?? "—"} / target ${k.target_value ?? "—"} ${k.unit ?? ""}`);
  }
  lines.push("");
  lines.push(`${projectKpis.length ? 3 : 2}. KPI PMO`);
  for (const k of kpis) lines.push(`   - ${k.def.code} ${k.def.name}: ${k.display} (${STATUS_LABEL[k.status]}) — ${k.detail}`);
  lines.push("");
  lines.push(`${projectKpis.length ? 4 : 3}. Invoice & pembayaran`);
  if (invoices.length === 0) lines.push("   Belum ada invoice tercatat.");
  for (const inv of invoices) {
    const e = evaluateInvoice(inv, client, today);
    lines.push(`   - ${inv.invoice_number ?? "Invoice"}: ${PAYMENT_STATUS_LABEL[e.status]}${e.sendLagDays !== null ? `, kirim H+${e.sendLagDays} dari gajian` : ""}`);
  }
  if (cm?.value !== null && cm) lines.push(`   Capital multiplier: ${cm.value.toFixed(0)}% on time`);
  if (cm?.bastPending) lines.push("   Catatan: pending BAST/GR dari klien mempengaruhi capital multiplier.");
  lines.push("");
  lines.push(`${projectKpis.length ? 5 : 4}. Fulfillment`);
  lines.push(fr && fr.requested ? `   ${fr.filled}/${fr.requested} posisi terisi (${fr.value?.toFixed(0)}%)` : "   Tidak ada posisi jatuh tempo bulan ini.");

  return { summary: lines.join("\n"), kendala: ct?.issue ?? "", actionPlan: ct?.action_plan ?? "" };
}

function Mbr({ data, reload }: { data: AppData; reload: () => Promise<void> }) {
  const today = todayWIB();
  const defaultMonth = dayOf(today) <= 8 ? addMonths(monthOf(today), -1) : monthOf(today);
  const clients = myClients(data, today);
  const editable = editableClients(data, today);
  const canEdit = (cid: string) => canEditClient(data, cid, today);
  const [month, setMonth] = useState(defaultMonth);
  const [clientId, setClientId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const editor = useEditor();
  const shown = clients.filter((c) => !clientId || c.id === clientId);
  const reqs = mbrRequirements(data.v2, shown, month);
  const monthOptions = Array.from({ length: 12 }, (_, i) => addMonths(monthOf(today), -i));
  const sent = reqs.filter((r) => r.sentOnTime === true).length;

  async function generate(r: MbrRequirement) {
    setError(null);
    const draft = compileMbrDraft(data, r.client, month, today);
    if (r.report) {
      editor.open(r.report.id, { ...r.report, summary: draft.summary, kendala: r.report.kendala || draft.kendala, action_plan: r.report.action_plan || draft.actionPlan });
      return;
    }
    const { error } = await getSupabase().from("mbr_reports").insert({
      client_id: r.client.id,
      period_month: month,
      mbr_type: r.type,
      due_date: r.dueDate,
      method: r.method,
      status: "draft",
      summary: draft.summary,
      kendala: draft.kendala || null,
      action_plan: draft.actionPlan || null,
    });
    if (error) setError(error.message);
    else await reload();
  }

  return (
    <div className="stack">
      <section className="card">
        <div className="toolbar">
          <div>
            <h2>Monthly Business Report (MBR)</h2>
            <p className="muted small">
              Dikirim paling lambat tanggal 8 bulan berikutnya. Klien dengan 2 MBR (mis. Sony): PS tanggal 5, Proman tanggal 8, offline.
              Draft disusun otomatis dari Control Tower + Invoice + Fulfillment + KPI; PMO tinggal edit Kendala & Action Plan.
            </p>
          </div>
          <div className="actions">
            <ClientFilter clients={clients} value={clientId} onChange={setClientId} />
            <select value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Bulan laporan">
              {monthOptions.map((m) => (
                <option key={m} value={m}>
                  {formatMonth(m)}
                </option>
              ))}
            </select>
          </div>
        </div>
        <p className="small">
          Terkirim tepat waktu: <strong>{sent}/{reqs.length}</strong>
        </p>
      </section>

      {editor.editing && (
        <RecordForm
          key={editor.editing.key}
          table="mbr_reports"
          title="MBR"
          fields={MBR_FIELDS}
          initial={editor.editing.initial}
          clients={editable}
          projects={data.projects}
          canDelete={isManager(data.me) || editor.editing.initial.created_by === data.me.id}
          validate={(v) => (v.status === "terkirim" && !v.sent_date ? "Isi Tanggal Kirim untuk status Terkirim." : null)}
          onCancel={editor.close}
          onSaved={async () => {
            editor.close();
            await reload();
          }}
        />
      )}
      {error && <p className="error">{error}</p>}

      <section className="card">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Klien</th>
                <th>Tipe</th>
                <th>Batas</th>
                <th>Tanggal Kirim</th>
                <th>Metode</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {reqs.map((r) => {
                const late = r.sentOnTime === false || (!r.report?.sent_date && today > r.dueDate);
                return (
                  <tr key={`${r.client.id}-${r.type}`} className={late ? "row-red" : ""}>
                    <td>
                      {r.client.name} <BackupTag show={isBackupClient(data, r.client.id, today)} />
                    </td>
                    <td>{MBR_TYPE_LABEL[r.type]}</td>
                    <td className="nowrap">{formatDate(r.dueDate)}</td>
                    <td className="nowrap">{r.report?.sent_date ? formatDate(r.report.sent_date) : "—"}</td>
                    <td>{(r.report?.method ?? r.method) === "offline" ? "Offline" : "Online"}</td>
                    <td>
                      {!r.report ? (
                        <Pill tone={late ? "red" : "grey"}>Belum dibuat</Pill>
                      ) : r.report.status === "terkirim" ? (
                        <Pill tone={r.sentOnTime ? "green" : "red"}>{r.sentOnTime ? "Terkirim" : "Terkirim (terlambat)"}</Pill>
                      ) : (
                        <Pill tone={late ? "red" : "amber"}>{r.report.status === "siap_kirim" ? "Siap Kirim" : "Draft"}</Pill>
                      )}
                      <div><FileLink path={r.report?.file_path} label="File" /></div>
                    </td>
                    <td>
                      {canEdit(r.client.id) ? (
                      <div className="actions">
                        <button className="small-btn" onClick={() => generate(r)}>
                          {r.report ? "Generate ulang draft" : "Generate draft"}
                        </button>
                        {r.report && (
                          <button className="secondary small-btn" onClick={() => editor.open(r.report!.id, { ...r.report! })}>
                            Edit
                          </button>
                        )}
                      </div>
                      ) : (
                        <span className="muted small">Read-only</span>
                      )}
                    </td>
                  </tr>
                );
              })}
              {reqs.length === 0 && (
                <tr>
                  <td colSpan={7} className="muted">Belum ada klien.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {reqs.filter((r) => r.report?.summary).map((r) => (
        <section key={r.report!.id} className="card">
          <h3>
            Draft {r.client.name} · {MBR_TYPE_LABEL[r.type]}
          </h3>
          <pre className="draft">{r.report!.summary}</pre>
          {r.report!.kendala && <p><strong>Kendala:</strong> {r.report!.kendala}</p>}
          {r.report!.action_plan && <p><strong>Action Plan:</strong> {r.report!.action_plan}</p>}
          <button className="secondary small-btn" onClick={() => navigator.clipboard?.writeText(`${r.report!.summary}\n\nKendala:\n${r.report!.kendala ?? ""}\n\nAction Plan:\n${r.report!.action_plan ?? ""}`)}>
            Salin teks
          </button>
        </section>
      ))}
    </div>
  );
}
