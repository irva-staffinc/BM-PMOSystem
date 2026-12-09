"use client";

import { IconAlert, IconArrowRight, IconFlag } from "@/components/icons";
import { useState } from "react";
import AppShell from "@/components/AppShell";
import { BackupTag, ClientFilter, Pill, RecordForm, useEditor, type Field } from "@/components/ui";
import { addMonths, formatDate, formatMonth, monthOf, monthPeriod, todayWIB } from "@/lib/dates";
import { canEditClient, editableClients, getSupabase, isBackupClient, isManager, myClients, type AmsCandidate, type AppData, type CandidateStage } from "@/lib/supabase";
import {
  STAGES,
  STAGE_LABEL,
  STALE_DAYS,
  candidateFlags,
  fridayChecklist,
  fulfillmentRates,
  positionFill,
  weekCycle,
} from "@/lib/v2";

const CHANNEL_LABEL: Record<string, string> = { linkedin: "LinkedIn", job_post: "Job Post", referral: "Referral", lainnya: "Lainnya" };

export default function FulfillmentPage() {
  return <AppShell>{(data, reload) => <Fulfillment data={data} reload={reload} />}</AppShell>;
}

function Fulfillment({ data, reload }: { data: AppData; reload: () => Promise<void> }) {
  const today = todayWIB();
  const cycle = weekCycle(today);
  const clients = myClients(data, today);
  const editable = editableClients(data, today);
  const canEdit = (cid: string) => canEditClient(data, cid, today);
  const [clientId, setClientId] = useState("");
  const defaultClient = (clientId && canEdit(clientId) ? clientId : editable[0]?.id) || "";
  const [month, setMonth] = useState(monthOf(today));
  const [showDropped, setShowDropped] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const editor = useEditor();
  const manager = isManager(data.me);

  const shownClients = clients.filter((c) => !clientId || c.id === clientId);
  const ids = new Set(shownClients.map((c) => c.id));
  const positions = data.v2.positions.filter((p) => ids.has(p.client_id));
  const candidates = data.v2.candidates.filter((c) => ids.has(c.client_id));
  const positionName = new Map(data.v2.positions.map((p) => [p.id, p.position_title]));
  const clientName = new Map(data.clients.map((c) => [c.id, c.name]));
  const stale = candidates.filter((c) => candidateFlags(c, today).stale);
  const notInjected = candidates.filter((c) => candidateFlags(c, today).notInjected);
  const rates = fulfillmentRates(data.v2, shownClients, month, monthPeriod(month, today).evalDate);
  const monthOptions = Array.from({ length: 12 }, (_, i) => addMonths(monthOf(today), 2 - i));

  const positionFields: Field[] = [
    { key: "client_id", label: "Klien", type: "client", required: true },
    { key: "project_id", label: "Project", type: "project" },
    { key: "position_title", label: "Posisi", type: "text", required: true },
    { key: "qty_requested", label: "Jumlah diminta", type: "number", required: true },
    { key: "qty_cancelled", label: "Jumlah dibatalkan klien", type: "number" },
    { key: "request_date", label: "Tanggal permintaan", type: "date", required: true },
    { key: "needed_by_date", label: "Dibutuhkan paling lambat", type: "date", required: true, help: "Menentukan bulan Fulfillment Rate." },
    { key: "status", label: "Status", type: "select", required: true, options: [
      { value: "open", label: "Open" }, { value: "closed", label: "Closed" }, { value: "cancelled", label: "Cancelled" },
    ] },
    { key: "ams_job_ref", label: "Ref. job di AMS", type: "text" },
    { key: "notes", label: "Catatan", type: "textarea" },
  ];

  const candidateFields: Field[] = [
    { key: "client_id", label: "Klien", type: "client", required: true },
    { key: "position_id", label: "Posisi", type: "select", options: (v) =>
      data.v2.positions.filter((p) => p.client_id === v.client_id).map((p) => ({ value: p.id, label: p.position_title })) },
    { key: "candidate_name", label: "Nama kandidat", type: "text", required: true },
    { key: "source", label: "Sumber", type: "select", required: true, options: [
      { value: "ams", label: "AMS" }, { value: "external", label: "Eksternal (di luar AMS)" },
    ] },
    { key: "external_channel", label: "Channel eksternal", type: "select", showIf: (v) => v.source === "external",
      options: Object.entries(CHANNEL_LABEL).map(([value, label]) => ({ value, label })) },
    { key: "stage", label: "Stage", type: "select", required: true, options: [...STAGES, { value: "dropped", label: "Drop" }] },
    { key: "join_date", label: "Tanggal Join", type: "date", showIf: (v) => v.stage === "join" || v.stage === "injected" },
    { key: "drop_reason", label: "Alasan drop", type: "text", showIf: (v) => v.stage === "dropped" },
    { key: "ams_candidate_ref", label: "Ref. kandidat di AMS", type: "text" },
    { key: "notes", label: "Catatan", type: "textarea" },
  ];

  async function moveStage(c: AmsCandidate, stage: CandidateStage) {
    setError(null);
    const { error } = await getSupabase().from("ams_candidates").update({ stage }).eq("id", c.id);
    if (error) setError(error.message);
    else await reload();
  }

  async function inject(c: AmsCandidate) {
    setError(null);
    const { error } = await getSupabase()
      .from("ams_candidates")
      .update({ stage: "injected", injected_to_ams: true })
      .eq("id", c.id);
    if (error) setError(error.message);
    else await reload();
  }

  const columns = STAGES.map((s) => s.value);
  const nextStage = (s: CandidateStage) => columns[columns.indexOf(s) + 1] as CandidateStage | undefined;

  return (
    <div className="stack">
      <section className="card">
        <div className="toolbar">
          <div>
            <h2>Fulfillment AMS</h2>
            <p className="muted small">
              HR Shortlist → Scheduling → Interview → Offer → Join → Injected to AMS. Update setiap Jumat ({formatDate(cycle.friday)}).
              Worker Fulfillment Rate dihitung otomatis dari board ini (tidak ada input manual).
            </p>
          </div>
          <div className="actions">
            <button className="secondary" disabled={editable.length === 0} onClick={() => editor.open("pos", { client_id: defaultClient, status: "open", qty_cancelled: 0, request_date: today })}>
              + Posisi
            </button>
            <button disabled={editable.length === 0} onClick={() => editor.open("cand", { client_id: defaultClient, source: "ams", stage: "hr_shortlist" })}>
              + Kandidat
            </button>
          </div>
        </div>
        <div className="actions filters">
          <ClientFilter clients={clients} value={clientId} onChange={setClientId} />
          <label className="inline">
            <input type="checkbox" checked={showDropped} onChange={(e) => setShowDropped(e.target.checked)} /> Tampilkan kandidat drop
          </label>
        </div>
      </section>

      {(stale.length > 0 || notInjected.length > 0) && (
        <div className="stack-sm">
          {stale.length > 0 && (
            <div className="banner banner-danger">
              <IconFlag /> {stale.length} kandidat tidak bergerak sejak Jumat lalu (≥ {STALE_DAYS} hari):{" "}
              {stale.map((c) => `${c.candidate_name} (${clientName.get(c.client_id)})`).join(", ")}
            </div>
          )}
          {notInjected.length > 0 && (
            <div className="banner banner-warning">
              <IconAlert /> Join tapi belum di-inject ke AMS: {notInjected.map((c) => c.candidate_name).join(", ")}
            </div>
          )}
        </div>
      )}

      {editor.editing && (
        <RecordForm
          key={editor.editing.key}
          table={editor.editing.key.startsWith("pos") ? "ams_positions" : "ams_candidates"}
          title={editor.editing.key.startsWith("pos") ? "Posisi" : "Kandidat"}
          fields={editor.editing.key.startsWith("pos") ? positionFields : candidateFields}
          initial={editor.editing.initial}
          clients={editable}
          projects={data.projects}
          canDelete={manager || editor.editing.initial.created_by === data.me.id}
          transform={(v) => {
            if (!editor.editing?.key.startsWith("pos")) {
              const pos = data.v2.positions.find((p) => p.id === v.position_id);
              return { ...v, project_id: pos?.project_id ?? null, external_channel: v.source === "external" ? v.external_channel : null };
            }
            return v;
          }}
          onCancel={editor.close}
          onSaved={async () => {
            editor.close();
            await reload();
          }}
        />
      )}
      {error && <p className="error">{error}</p>}

      <section className="card">
        <h3>Board kandidat</h3>
        <div className="kanban">
          {[...columns, ...(showDropped ? (["dropped"] as CandidateStage[]) : [])].map((stage) => {
            const items = candidates.filter((c) => c.stage === stage);
            return (
              <div key={stage} className="kanban-col">
                <div className="kanban-head">
                  {STAGE_LABEL[stage]} <span className="muted">({items.length})</span>
                </div>
                {items.map((c) => {
                  const f = candidateFlags(c, today);
                  const next = nextStage(c.stage);
                  return (
                    <div key={c.id} className={`kanban-card ${f.stale ? "flag-red" : f.notInjected ? "flag-amber" : ""}`}>
                      <strong>{c.candidate_name}</strong>
                      <div className="muted small">
                        {clientName.get(c.client_id)}
                        {c.position_id && ` · ${positionName.get(c.position_id)}`}
                      </div>
                      <div className="small">
                        {c.source === "ams" ? <Pill tone="blue">AMS</Pill> : <Pill tone="grey">{CHANNEL_LABEL[c.external_channel ?? "lainnya"] ?? "Eksternal"}</Pill>}{" "}
                        <span className="muted">{f.daysInStage} hari di stage ini</span>
                      </div>
                      {f.stale && <div className="small text-danger with-icon"><IconFlag size={14} /> Tidak bergerak sejak Jumat lalu</div>}
                      {f.notInjected && <div className="small warn-text with-icon"><IconAlert size={14} /> Belum di-inject ke AMS</div>}
                      {c.join_date && <div className="muted small">Join {formatDate(c.join_date)}</div>}
                      {canEdit(c.client_id) ? (
                      <div className="actions">
                        {next && next !== "injected" && (
                          <button className="small-btn" onClick={() => moveStage(c, next)}>
                            {STAGE_LABEL[next]} <IconArrowRight size={14} />
                          </button>
                        )}
                        {c.stage === "join" && (
                          <button className="small-btn" onClick={() => inject(c)}>
                            Inject ke AMS
                          </button>
                        )}
                        <button className="secondary small-btn" onClick={() => editor.open(`cand-${c.id}`, { ...c })}>
                          Edit
                        </button>
                      </div>
                      ) : (
                        <BackupTag show />
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
        <p className="muted small">
          Kandidat dari luar AMS (LinkedIn/Job Post) tetap dicatat di sini dengan sumber &quot;Eksternal&quot;, lalu klik
          &quot;Inject ke AMS&quot; setelah Join.
        </p>
      </section>

      <section className="card">
        <h3>Posisi</h3>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Klien</th>
                <th>Posisi</th>
                <th>Diminta</th>
                <th>Terisi</th>
                <th>Dibutuhkan</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {positions.map((p) => {
                const fill = positionFill(p, data.v2.candidates);
                return (
                  <tr key={p.id}>
                    <td>
                      {clientName.get(p.client_id)} <BackupTag show={isBackupClient(data, p.client_id, today)} />
                    </td>
                    <td>{p.position_title}</td>
                    <td>
                      {p.qty_requested}
                      {p.qty_cancelled > 0 && <span className="muted small"> (batal {p.qty_cancelled})</span>}
                    </td>
                    <td>
                      {fill.filled}/{fill.need}
                    </td>
                    <td className="nowrap">{formatDate(p.needed_by_date)}</td>
                    <td>{p.status}</td>
                    <td>
                      {canEdit(p.client_id) ? (
                        <button className="secondary small-btn" onClick={() => editor.open(`pos-${p.id}`, { ...p })}>
                          Edit
                        </button>
                      ) : (
                        <span className="muted small">Read-only</span>
                      )}
                    </td>
                  </tr>
                );
              })}
              {positions.length === 0 && (
                <tr>
                  <td colSpan={7} className="muted">
                    Belum ada posisi.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card">
        <div className="toolbar">
          <h3>Worker Fulfillment Rate per klien</h3>
          <select value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Bulan">
            {monthOptions.map((m) => (
              <option key={m} value={m}>
                {formatMonth(m)}
              </option>
            ))}
          </select>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Klien</th>
                <th>Posisi dibutuhkan</th>
                <th>Terisi (Join/Injected)</th>
                <th>Fulfillment Rate</th>
                <th>Update Jumat ini</th>
              </tr>
            </thead>
            <tbody>
              {rates.map((r) => {
                const chk = fridayChecklist(data, r.client.id, today);
                return (
                  <tr key={r.client.id}>
                    <td>{r.client.name}</td>
                    <td>{r.requested}</td>
                    <td>{r.filled}</td>
                    <td>
                      {r.value === null ? (
                        <Pill tone="grey">N/A</Pill>
                      ) : (
                        <Pill tone={r.value >= 90 ? "green" : r.value >= 80 ? "amber" : "red"}>{r.value.toFixed(0)}%</Pill>
                      )}
                    </td>
                    <td>
                      {chk.fulfillment ? <Pill tone="green">Sudah</Pill> : <Pill tone="red">Belum</Pill>}
                      {chk.fulfillmentLast && <span className="muted small"> {formatDate(chk.fulfillmentLast)}</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="muted small">Target ≥ 90%. Dihitung dari posisi yang dibutuhkan di bulan ini; &quot;Update Jumat ini&quot; dicek dari perubahan terakhir di board (klien tanpa posisi/kandidat aktif dianggap sudah).</p>
      </section>
    </div>
  );
}
