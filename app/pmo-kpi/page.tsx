"use client";

import { IconClock, IconFlag, IconInfo } from "@/components/icons";
import { useState } from "react";
import AppShell from "@/components/AppShell";
import { BackupTag, ClientFilter, FileLink, Pill, RecordForm, useEditor, type Field, type Values } from "@/components/ui";
import { diffDays, formatDate, monthOf, quarterLabelOf, todayWIB } from "@/lib/dates";
import {
  canEditClient,
  editableClients,
  isBackupClient,
  isManager,
  myClients,
  type AppData,
  type Client,
  type ClientSurvey,
  type PksRecord,
  type WorkerContract,
} from "@/lib/supabase";
import {
  BALL_HOLDER_LABEL,
  CSAT_TIP,
  PCA_STATUS_LABEL,
  PKS_STATUS,
  POD_CHECKLIST,
  POD_STATUS_LABEL,
  activeProjectsOf,
  isWorking,
  pcaStatus,
  pksH90Flags,
  pksStatusLabel,
  podStatus,
  surveyNeedsReminder,
  workingWithoutContract,
} from "@/lib/v2";

type Tab = "survey" | "pks" | "contract" | "docs";

export default function PmoKpiPage() {
  return <AppShell>{(data, reload) => <PmoKpi data={data} reload={reload} />}</AppShell>;
}

function PmoKpi({ data, reload }: { data: AppData; reload: () => Promise<void> }) {
  const today = todayWIB();
  const clients = myClients(data, today);
  const [tab, setTab] = useState<Tab>("survey");
  const [clientId, setClientId] = useState("");
  const editor = useEditor();
  const shown = clients.filter((c) => !clientId || c.id === clientId);
  const ids = new Set(shown.map((c) => c.id));
  const clientName = new Map(data.clients.map((c) => [c.id, c.name]));
  const projectName = new Map(data.projects.map((p) => [p.id, p.name]));
  const canDelete = (v: Values) => isManager(data.me) || v.created_by === data.me.id;
  // PMO main: lihat + edit. PMO backup (secondary): hanya lihat & download (RLS menolak tulisan).
  const editable = editableClients(data, today);
  const canEdit = (cid: string) => canEditClient(data, cid, today);
  const isBackup = (cid: string) => isBackupClient(data, cid, today);
  const access = { canEdit, isBackup, canAdd: editable.length > 0 };
  const firstClient = (clientId && canEdit(clientId) ? clientId : editable[0]?.id) || "";

  const tabs: { id: Tab; label: string }[] = [
    { id: "survey", label: "CSAT & Pulse Check" },
    { id: "pks", label: "PKS" },
    { id: "contract", label: "Kontrak Worker" },
    { id: "docs", label: "POD & PCA" },
  ];

  const formProps = (table: string, title: string, fields: Field[], extra: Partial<Parameters<typeof RecordForm>[0]> = {}) =>
    editor.editing && (
      <RecordForm
        key={editor.editing.key}
        table={table}
        title={title}
        fields={fields}
        initial={editor.editing.initial}
        clients={editable}
        projects={data.projects}
        canDelete={canDelete(editor.editing.initial)}
        onCancel={editor.close}
        onSaved={async () => {
          editor.close();
          await reload();
        }}
        {...extra}
      />
    );

  return (
    <div className="stack">
      <section className="card">
        <div className="toolbar">
          <h2>KPI PMO: CSAT · Pulse · PKS · Kontrak · POD/PCA</h2>
          <ClientFilter clients={clients} value={clientId} onChange={setClientId} />
        </div>
        <nav className="tabs" style={{ marginTop: 12, marginBottom: 0 }}>
          {tabs.map((t) => (
            <button key={t.id} className={tab === t.id ? "active" : ""} onClick={() => { setTab(t.id); editor.close(); }}>
              {t.label}
            </button>
          ))}
        </nav>
      </section>

      {tab === "survey" && (
        <SurveySection
          access={access}
          data={data}
          ids={ids}
          today={today}
          clientName={clientName}
          onNew={(type) =>
            editor.open(`new-${type}`, {
              client_id: firstClient,
              survey_type: type,
              period: type === "csat" ? quarterLabelOf(monthOf(today)) : monthOf(today),
              status: "belum_isi",
              link_sent_date: today,
            })
          }
          onEdit={(s) => editor.open(s.id, { ...s })}
          form={formProps("client_surveys", "Survey", SURVEY_FIELDS, {
            transform: (v) => ({
              ...v,
              reminder_count: [v.reminder_1_date, v.reminder_2_date, v.reminder_3_date].filter(Boolean).length,
              filled_date: v.status === "sudah_isi" ? v.filled_date ?? today : null,
            }),
            validate: (v) => {
              const p = String(v.period ?? "");
              if (v.survey_type === "csat" && !/^\d{4}-Q[1-4]$/.test(p)) return "Periode CSAT format YYYY-Qn, mis. 2026-Q4.";
              if (v.survey_type === "pulse" && !/^\d{4}-\d{2}$/.test(p)) return "Periode Pulse format YYYY-MM.";
              if (v.status === "sudah_isi" && (v.score === "" || v.score === null || v.score === undefined)) return "Isi skor jika sudah diisi klien.";
              return null;
            },
          })}
        />
      )}

      {tab === "pks" && (
        <PksSection
          access={access}
          data={data}
          ids={ids}
          today={today}
          clientName={clientName}
          projectName={projectName}
          onNew={(type) =>
            editor.open(`new-pks-${type}`, {
              client_id: firstClient,
              pks_type: type,
              status: PKS_STATUS[type][0].value,
              extend_decision: "belum",
              ball_holder: type === "baru" ? "bd" : "pmo",
            })
          }
          onEdit={(r) => editor.open(r.id, { ...r })}
          form={formProps("pks_records", "PKS", PKS_FIELDS)}
        />
      )}

      {tab === "contract" && (
        <ContractSection
          access={access}
          data={data}
          ids={ids}
          today={today}
          clientName={clientName}
          onNew={() =>
            editor.open("new-contract", {
              client_id: firstClient,
              contract_kind: "new_joiner",
              contract_type: "PKWT",
              sign_status: "belum",
              work_status: "belum_mulai",
            })
          }
          onEdit={(w) => editor.open(w.id, { ...w })}
          form={formProps("worker_contracts", "Kontrak Worker", CONTRACT_FIELDS, {
            transform: (v) => (v.sign_status === "sudah" ? { ...v, obstacle: null } : v),
          })}
        />
      )}

      {tab === "docs" && (
        <DocsSection
          access={access}
          data={data}
          clients={shown}
          today={today}
          onNew={(clientId, projectId, type) =>
            editor.open(`new-${type}-${projectId}`, {
              client_id: clientId,
              project_id: projectId,
              doc_type: type,
              checklist: {},
              needs_update: false,
              assessed_date: type === "pca" ? today : null,
            })
          }
          onEdit={(d) => editor.open(d.id as string, { ...d })}
          form={formProps("project_documents", "Dokumen Project", DOC_FIELDS, {
            validate: (v) => (v.doc_type === "pca" && !v.assessed_date ? "Isi tanggal assessment PCA." : null),
          })}
        />
      )}
    </div>
  );
}

interface Access {
  canEdit: (clientId: string) => boolean;
  isBackup: (clientId: string) => boolean;
  canAdd: boolean;
}

const ReadOnly = () => <span className="muted small">Read-only</span>;

// ---------------------------------------------------------------------
// CSAT & Pulse
// ---------------------------------------------------------------------

const SURVEY_FIELDS: Field[] = [
  { key: "client_id", label: "Klien", type: "client", required: true },
  { key: "survey_type", label: "Jenis", type: "select", required: true, options: [
    { value: "csat", label: "CSAT (Decision Maker, Quarterly)" },
    { value: "pulse", label: "Pulse Check (User, Monthly)" },
  ] },
  { key: "period", label: "Periode", type: "text", required: true, placeholder: "2026-Q4 atau 2026-12", help: "CSAT: YYYY-Qn · Pulse: YYYY-MM" },
  { key: "respondent_name", label: "Nama responden", type: "text" },
  { key: "respondent_role", label: "Jabatan responden", type: "text" },
  { key: "link_sent_date", label: "Tanggal link dikirim", type: "date" },
  { key: "reminder_1_date", label: "Reminder 1", type: "date" },
  { key: "reminder_2_date", label: "Reminder 2", type: "date" },
  { key: "reminder_3_date", label: "Reminder 3", type: "date" },
  { key: "status", label: "Status", type: "select", required: true, options: [
    { value: "belum_isi", label: "Belum Isi" }, { value: "sudah_isi", label: "Sudah Isi" },
  ] },
  { key: "filled_date", label: "Tanggal diisi", type: "date", showIf: (v) => v.status === "sudah_isi" },
  { key: "score", label: "Skor (1–10)", type: "number", showIf: (v) => v.status === "sudah_isi" },
  { key: "notes", label: "Catatan", type: "textarea" },
];

function SurveySection({
  access, data, ids, today, clientName, onNew, onEdit, form,
}: {
  data: AppData;
  ids: Set<string>;
  today: string;
  clientName: Map<string, string>;
  access: Access;
  onNew: (t: "csat" | "pulse") => void;
  onEdit: (s: ClientSurvey) => void;
  form: React.ReactNode;
}) {
  const rows = data.v2.surveys.filter((s) => ids.has(s.client_id));
  const reminders = rows.filter((s) => surveyNeedsReminder(s, today));
  return (
    <>
      <div className="banner banner-neutral"><IconInfo /> {CSAT_TIP}</div>
      <p className="muted small">
        <strong>CSAT</strong> = Decision Maker, per kuartal (target skor ≥ 8). <strong>Pulse Check</strong> = User, setiap bulan.
        Jika 7 hari setelah link dikirim belum diisi → &quot;Perlu Reminder ke Klien&quot;.
      </p>
      {reminders.length > 0 && (
        <div className="banner banner-danger">
          <IconFlag /> Perlu Reminder ke Klien: {reminders.map((s) => `${clientName.get(s.client_id)} (${s.survey_type === "csat" ? "CSAT" : "Pulse"} ${s.period})`).join(", ")}
        </div>
      )}
      {form}
      <section className="card">
        <div className="toolbar">
          <h3>Survey klien</h3>
          <div className="actions">
            <button disabled={!access.canAdd} onClick={() => onNew("csat")}>+ CSAT</button>
            <button className="secondary" disabled={!access.canAdd} onClick={() => onNew("pulse")}>+ Pulse Check</button>
          </div>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Klien</th>
                <th>Jenis</th>
                <th>Periode</th>
                <th>Link dikirim</th>
                <th>Reminder</th>
                <th>Status</th>
                <th>Skor</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => {
                const flag = surveyNeedsReminder(s, today);
                return (
                  <tr key={s.id} className={flag ? "row-red" : ""}>
                    <td>
                      {clientName.get(s.client_id)} <BackupTag show={access.isBackup(s.client_id)} />
                      {s.respondent_name && <div className="muted small">{s.respondent_name}{s.respondent_role ? ` · ${s.respondent_role}` : ""}</div>}
                    </td>
                    <td>{s.survey_type === "csat" ? "CSAT (DM)" : "Pulse (User)"}</td>
                    <td>{s.period}</td>
                    <td className="nowrap">
                      {s.link_sent_date ? formatDate(s.link_sent_date) : "—"}
                      {s.link_sent_date && s.status === "belum_isi" && (
                        <div className="muted small">{diffDays(s.link_sent_date, today)} hari lalu</div>
                      )}
                    </td>
                    <td>{s.reminder_count}/3</td>
                    <td>
                      {s.status === "sudah_isi" ? <Pill tone="green">Sudah Isi</Pill> : <Pill tone="grey">Belum Isi</Pill>}
                      {flag && <div className="small text-danger">Perlu Reminder ke Klien</div>}
                    </td>
                    <td>
                      {s.score === null ? "—" : <Pill tone={s.survey_type === "csat" && s.score < 8 ? "red" : "green"}>{s.score}</Pill>}
                    </td>
                    <td>
                      {access.canEdit(s.client_id) ? <button className="secondary small-btn" onClick={() => onEdit(s)}>Edit</button> : <ReadOnly />}
                    </td>
                  </tr>
                );
              })}
              {rows.length === 0 && (
                <tr><td colSpan={8} className="muted">Belum ada survey.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

// ---------------------------------------------------------------------
// PKS
// ---------------------------------------------------------------------

const PKS_FIELDS: Field[] = [
  { key: "client_id", label: "Klien", type: "client", required: true },
  { key: "project_id", label: "Project", type: "project" },
  { key: "pks_type", label: "Jenis PKS", type: "select", required: true, options: [
    { value: "baru", label: "PKS Baru" }, { value: "perpanjangan", label: "PKS Perpanjangan" },
  ] },
  { key: "pks_number", label: "No. PKS", type: "text" },
  { key: "status", label: "Status", type: "select", required: true,
    options: (v) => PKS_STATUS[(v.pks_type as PksRecord["pks_type"]) ?? "baru"] },
  { key: "ball_holder", label: "Bola ada di", type: "select",
    options: Object.entries(BALL_HOLDER_LABEL).map(([value, label]) => ({ value, label })) },
  { key: "start_date", label: "Mulai berlaku", type: "date" },
  { key: "end_date", label: "Berakhir", type: "date", help: "Dipakai untuk reminder H-90 perpanjangan." },
  { key: "extend_decision", label: "Keputusan perpanjang", type: "select", required: true,
    showIf: (v) => v.pks_type === "perpanjangan", options: [
      { value: "belum", label: "Belum diputuskan" }, { value: "ya", label: "Diperpanjang" }, { value: "tidak", label: "Tidak diperpanjang" },
    ] },
  { key: "addendum_changes", label: "Perubahan di addendum", type: "textarea", showIf: (v) => v.pks_type === "perpanjangan" },
  { key: "slack_link", label: "Link thread Slack", type: "text", placeholder: "https://…slack.com/…" },
  { key: "history", label: "History / catatan tektokan", type: "textarea" },
  { key: "file_path", label: "File PKS", type: "file", folder: "pks", accept: ".pdf,.doc,.docx" },
];

function PksSection({
  access, data, ids, today, clientName, projectName, onNew, onEdit, form,
}: {
  data: AppData;
  ids: Set<string>;
  today: string;
  clientName: Map<string, string>;
  projectName: Map<string, string>;
  access: Access;
  onNew: (t: PksRecord["pks_type"]) => void;
  onEdit: (r: PksRecord) => void;
  form: React.ReactNode;
}) {
  const rows = data.v2.pks.filter((r) => ids.has(r.client_id));
  const h90 = pksH90Flags(data.v2, today, ids);
  const timeline = (r: PksRecord) => {
    const steps = PKS_STATUS[r.pks_type].filter((s) => s.value !== "tidak_diperpanjang");
    const idx = steps.findIndex((s) => s.value === r.status);
    return (
      <div className="timeline">
        {steps.map((s, i) => (
          <span key={s.value} className={i < idx ? "done" : i === idx ? "current" : ""}>{s.label}</span>
        ))}
      </div>
    );
  };
  return (
    <>
      {h90.length > 0 && (
        <div className="banner banner-warning">
          <IconClock /> Reminder H-90: {h90.map((f) => `${clientName.get(f.record.client_id)} — ${f.text}`).join(" · ")}
        </div>
      )}
      {form}
      <section className="card">
        <div className="toolbar">
          <h3>PKS</h3>
          <div className="actions">
            <button disabled={!access.canAdd} onClick={() => onNew("baru")}>+ PKS Baru</button>
            <button className="secondary" disabled={!access.canAdd} onClick={() => onNew("perpanjangan")}>+ PKS Perpanjangan</button>
          </div>
        </div>
        <p className="muted small">
          PKS Baru: Di BD → Feedback Legal → Draft ke Klien → Tektokan → Fully Signed. Perpanjangan: H-90 Follow Up → Request
          Addendum → Draft Kirim → Tektokan → Fully Signed.
        </p>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Klien / Project</th>
                <th>Jenis</th>
                <th>Progres</th>
                <th>Bola di</th>
                <th>Berlaku</th>
                <th>History</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>
                    <strong>{clientName.get(r.client_id)}</strong> <BackupTag show={access.isBackup(r.client_id)} />
                    {r.project_id && <div className="muted small">{projectName.get(r.project_id)}</div>}
                    {r.pks_number && <div className="muted small">{r.pks_number}</div>}
                  </td>
                  <td>{r.pks_type === "baru" ? "Baru" : "Perpanjangan"}</td>
                  <td>
                    <Pill tone={r.status === "fully_signed" ? "green" : r.status === "tidak_diperpanjang" ? "grey" : "amber"}>
                      {pksStatusLabel(r.pks_type, r.status)}
                    </Pill>
                    {timeline(r)}
                    {r.addendum_changes && <div className="small">Addendum: {r.addendum_changes}</div>}
                  </td>
                  <td>{r.ball_holder ? BALL_HOLDER_LABEL[r.ball_holder] : "—"}</td>
                  <td className="nowrap small">
                    {r.start_date ? formatDate(r.start_date) : "—"} – {r.end_date ? formatDate(r.end_date) : "—"}
                  </td>
                  <td className="small">
                    {r.slack_link && (
                      <a href={r.slack_link} target="_blank" rel="noopener noreferrer">Thread Slack</a>
                    )}
                    {r.history && <div className="clamp">{r.history}</div>}
                    <FileLink path={r.file_path} label="File PKS" />
                  </td>
                  <td>
                    {access.canEdit(r.client_id) ? <button className="secondary small-btn" onClick={() => onEdit(r)}>Edit</button> : <ReadOnly />}
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr><td colSpan={7} className="muted">Belum ada data PKS.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

// ---------------------------------------------------------------------
// Kontrak worker
// ---------------------------------------------------------------------

const CONTRACT_FIELDS: Field[] = [
  { key: "client_id", label: "Klien", type: "client", required: true },
  { key: "project_id", label: "Project", type: "project" },
  { key: "worker_name", label: "Nama worker", type: "text", required: true },
  { key: "worker_ref", label: "ID worker (opsional)", type: "text" },
  { key: "contract_kind", label: "Label", type: "select", required: true, options: [
    { value: "new_joiner", label: "New Joiner" }, { value: "perpanjangan", label: "Perpanjangan" },
  ] },
  { key: "contract_type", label: "Jenis kontrak", type: "select", required: true,
    options: ["PKWT", "PKWTT", "Harian", "Kemitraan", "Lainnya"].map((v) => ({ value: v, label: v })) },
  { key: "sign_status", label: "Status tanda tangan", type: "select", required: true, options: [
    { value: "belum", label: "Belum" }, { value: "di_privy", label: "Di Privy" }, { value: "sudah", label: "Sudah" },
  ] },
  { key: "obstacle", label: "Kendala", type: "select", showIf: (v) => v.sign_status !== "sudah", options: [
    { value: "di_privy", label: "Di Privy" }, { value: "isi_kontrak", label: "Isi Kontrak" }, { value: "lainnya", label: "Lainnya" },
  ] },
  { key: "obstacle_note", label: "Catatan kendala", type: "text", showIf: (v) => v.sign_status !== "sudah" },
  { key: "work_status", label: "Status kerja", type: "select", required: true, options: [
    { value: "belum_mulai", label: "Belum mulai" }, { value: "bekerja", label: "Sedang bekerja" }, { value: "selesai", label: "Selesai" },
  ] },
  { key: "start_date", label: "Mulai kontrak", type: "date" },
  { key: "end_date", label: "Akhir kontrak", type: "date" },
  { key: "file_path", label: "File kontrak", type: "file", folder: "kontrak", accept: ".pdf" },
];

const SIGN_LABEL: Record<WorkerContract["sign_status"], string> = { belum: "Belum", di_privy: "Di Privy", sudah: "Sudah" };
const OBSTACLE_LABEL: Record<string, string> = { di_privy: "Di Privy", isi_kontrak: "Isi Kontrak", lainnya: "Lainnya" };

function ContractSection({
  access, data, ids, today, clientName, onNew, onEdit, form,
}: {
  data: AppData;
  ids: Set<string>;
  today: string;
  clientName: Map<string, string>;
  access: Access;
  onNew: () => void;
  onEdit: (w: WorkerContract) => void;
  form: React.ReactNode;
}) {
  const rows = data.v2.contracts.filter((w) => ids.has(w.client_id));
  const noContract = rows.filter((w) => workingWithoutContract(w, today));
  const working = rows.filter((w) => isWorking(w, today));
  const signed = working.filter((w) => w.sign_status === "sudah").length;
  return (
    <>
      {noContract.length > 0 && (
        <div className="banner banner-danger big-flag">
          <IconFlag size={20} /> WORKER BEKERJA TANPA KONTRAK ({noContract.length}): {noContract.map((w) => `${w.worker_name} (${clientName.get(w.client_id)})`).join(", ")}
        </div>
      )}
      {form}
      <section className="card">
        <div className="toolbar">
          <div>
            <h3>Contract Compliance per worker</h3>
            <p className="muted small">
              Compliance: {signed}/{working.length} worker yang sedang bekerja sudah tanda tangan kontrak.
            </p>
          </div>
          <button disabled={!access.canAdd} onClick={onNew}>+ Worker</button>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Nama</th>
                <th>Klien</th>
                <th>Label</th>
                <th>Jenis</th>
                <th>Tanda tangan</th>
                <th>Kendala</th>
                <th>Status kerja</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((w) => {
                const flag = workingWithoutContract(w, today);
                return (
                  <tr key={w.id} className={flag ? "row-red" : ""}>
                    <td>
                      <strong>{w.worker_name}</strong>
                      {flag && <div className="text-danger small">WORKER BEKERJA TANPA KONTRAK</div>}
                    </td>
                    <td>
                      {clientName.get(w.client_id)} <BackupTag show={access.isBackup(w.client_id)} />
                    </td>
                    <td>
                      <Pill tone={w.contract_kind === "new_joiner" ? "blue" : "grey"}>
                        {w.contract_kind === "new_joiner" ? "New Joiner" : "Perpanjangan"}
                      </Pill>
                    </td>
                    <td>{w.contract_type}</td>
                    <td>
                      <Pill tone={w.sign_status === "sudah" ? "green" : w.sign_status === "di_privy" ? "amber" : "red"}>
                        {SIGN_LABEL[w.sign_status]}
                      </Pill>
                    </td>
                    <td className="small">
                      {w.obstacle ? OBSTACLE_LABEL[w.obstacle] : "—"}
                      {w.obstacle_note && <div className="muted">{w.obstacle_note}</div>}
                    </td>
                    <td className="small">
                      {w.work_status === "bekerja" ? "Bekerja" : w.work_status === "selesai" ? "Selesai" : "Belum mulai"}
                      {w.start_date && <div className="muted">{formatDate(w.start_date)}</div>}
                    </td>
                    <td>
                      {access.canEdit(w.client_id) ? <button className="secondary small-btn" onClick={() => onEdit(w)}>Edit</button> : <ReadOnly />}
                      <FileLink path={w.file_path} label="Kontrak" />
                    </td>
                  </tr>
                );
              })}
              {rows.length === 0 && (
                <tr><td colSpan={8} className="muted">Belum ada data kontrak worker.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

// ---------------------------------------------------------------------
// POD & PCA
// ---------------------------------------------------------------------

const DOC_FIELDS: Field[] = [
  { key: "client_id", label: "Klien", type: "client", required: true },
  { key: "project_id", label: "Project", type: "project", required: true },
  { key: "doc_type", label: "Dokumen", type: "select", required: true, options: [
    { value: "pod", label: "POD — Project Overview Document" }, { value: "pca", label: "PCA — Project Complexity Assessment" },
  ] },
  { key: "file_path", label: "File", type: "file", folder: "dokumen", accept: ".pdf,.doc,.docx,.xlsx,.pptx" },
  { key: "version", label: "Versi", type: "text" },
  { key: "checklist", label: "Checklist isi POD", type: "checklist", showIf: (v) => v.doc_type === "pod",
    options: POD_CHECKLIST.map((c) => ({ value: c.key, label: c.label })) },
  { key: "needs_update", label: "Perlu update", type: "bool", showIf: (v) => v.doc_type === "pod" },
  { key: "assessed_date", label: "Tanggal assessment", type: "date", showIf: (v) => v.doc_type === "pca" },
  { key: "complexity_level", label: "Tingkat kompleksitas", type: "select", showIf: (v) => v.doc_type === "pca", options: [
    { value: "low", label: "Low" }, { value: "medium", label: "Medium" }, { value: "high", label: "High" },
  ] },
  { key: "next_due_date", label: "Jadwal assessment berikutnya", type: "date", showIf: (v) => v.doc_type === "pca",
    help: "Kosongkan untuk otomatis: 3 bulan setelah assessment pertama, lalu tiap 6 bulan." },
  { key: "notes", label: "Catatan", type: "textarea" },
];

function DocsSection({
  access, data, clients, today, onNew, onEdit, form,
}: {
  data: AppData;
  clients: Client[];
  today: string;
  access: Access;
  onNew: (clientId: string, projectId: string, type: "pod" | "pca") => void;
  onEdit: (d: Values) => void;
  form: React.ReactNode;
}) {
  return (
    <>
      <p className="muted small">
        POD = handbook project supaya PMO sekunder bisa take over. PCA dilakukan saat join project, 3 bulan setelahnya, lalu tiap 6 bulan.
      </p>
      {form}
      <section className="card">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Klien / Project</th>
                <th>POD</th>
                <th>Checklist POD</th>
                <th>PCA</th>
                <th>Jadwal PCA berikutnya</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {clients.flatMap((c) =>
                activeProjectsOf(data.projects, c.id, today).map((p) => {
                  const pod = podStatus(data.v2.documents, p.id);
                  const pca = pcaStatus(data.v2.documents, p, today);
                  return (
                    <tr key={p.id}>
                      <td>
                        <strong>{c.name}</strong> <BackupTag show={access.isBackup(c.id)} />
                        <div className="muted small">{p.name}</div>
                      </td>
                      <td>
                        <Pill tone={pod.status === "ada" ? "green" : pod.status === "perlu_update" ? "amber" : "red"}>
                          {POD_STATUS_LABEL[pod.status]}
                        </Pill>
                        <div><FileLink path={pod.doc?.file_path} label="POD" /></div>
                      </td>
                      <td className="small">
                        {pod.checklistDone}/{pod.checklistTotal}
                        {pod.doc && pod.checklistDone < pod.checklistTotal && (
                          <div className="muted">
                            Kurang: {POD_CHECKLIST.filter((x) => !pod.doc?.checklist?.[x.key]).map((x) => x.label).join(", ")}
                          </div>
                        )}
                      </td>
                      <td>
                        <Pill tone={pca.status === "sudah_assess" ? "green" : pca.status === "jatuh_tempo" ? "red" : "grey"}>
                          {PCA_STATUS_LABEL[pca.status]}
                        </Pill>
                        {pca.doc?.complexity_level && <div className="small muted">Level {pca.doc.complexity_level}</div>}
                        <div><FileLink path={pca.doc?.file_path} label="PCA" /></div>
                      </td>
                      <td className="nowrap">{formatDate(pca.nextDue)}</td>
                      <td>
                        {access.canEdit(c.id) ? (
                        <div className="actions">
                          {pod.doc ? (
                            <button className="secondary small-btn" onClick={() => onEdit({ ...pod.doc })}>Update POD</button>
                          ) : (
                            <button className="small-btn" onClick={() => onNew(c.id, p.id, "pod")}>Drop File POD</button>
                          )}
                          <button className="small-btn" onClick={() => onNew(c.id, p.id, "pca")}>Drop File PCA</button>
                        </div>
                        ) : (
                          <ReadOnly />
                        )}
                      </td>
                    </tr>
                  );
                }),
              )}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
