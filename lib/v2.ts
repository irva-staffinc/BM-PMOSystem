// Logika V2 "Sistem Kerja Real PMO" (SPEC.md §10).
// Ritme mingguan: Jumat PMO update Invoice Tracker, Fulfillment AMS, Control Tower;
// Senin Control Tower dipresentasikan di Weekly Meeting.

import {
  addDays,
  addMonths,
  diffDays,
  lastDayOfMonth,
  monthOf,
  quarterLabelOf,
  wibDate,
  weekday,
} from "./dates";
import type {
  AmsCandidate,
  AmsPosition,
  AppData,
  AppUser,
  CandidateStage,
  Client,
  ClientProjectKpi,
  ClientSurvey,
  Invoice,
  MbrReport,
  MbrType,
  PaymentStatus,
  PksRecord,
  Project,
  ProjectDocument,
  Rag,
  V2Data,
  WorkerContract,
} from "./supabase";

// ---------------------------------------------------------------------
// Label
// ---------------------------------------------------------------------

export const PAYMENT_STATUS_LABEL: Record<PaymentStatus, string> = {
  belum_kirim: "Belum Kirim",
  menunggu_bast_gr: "Menunggu BAST/GR",
  menunggu_pembayaran: "Menunggu Pembayaran",
  sudah_dibayar: "Sudah Dibayar",
  overdue: "Overdue",
};

export const STAGES: { value: CandidateStage; label: string }[] = [
  { value: "hr_shortlist", label: "HR Shortlist" },
  { value: "scheduling", label: "Scheduling" },
  { value: "interview", label: "Interview" },
  { value: "offer", label: "Offer" },
  { value: "join", label: "Join" },
  { value: "injected", label: "Injected to AMS" },
];
export const STAGE_LABEL: Record<CandidateStage, string> = {
  ...(Object.fromEntries(STAGES.map((s) => [s.value, s.label])) as Record<CandidateStage, string>),
  dropped: "Drop",
};

export const RAG_LABEL: Record<Rag, string> = { green: "Green", amber: "Amber", red: "Red" };

export const PKS_STATUS: Record<PksRecord["pks_type"], { value: string; label: string }[]> = {
  baru: [
    { value: "di_bd", label: "Di BD" },
    { value: "feedback_legal", label: "Feedback Legal" },
    { value: "draft_ke_klien", label: "Draft ke Klien" },
    { value: "tektokan", label: "Tektokan" },
    { value: "fully_signed", label: "Fully Signed" },
  ],
  perpanjangan: [
    { value: "h90_follow_up", label: "H-90 Follow Up" },
    { value: "request_addendum", label: "Request Addendum" },
    { value: "draft_kirim", label: "Draft Kirim" },
    { value: "tektokan", label: "Tektokan" },
    { value: "fully_signed", label: "Fully Signed" },
    { value: "tidak_diperpanjang", label: "Tidak Diperpanjang" },
  ],
};
export const pksStatusLabel = (t: PksRecord["pks_type"], s: string) =>
  PKS_STATUS[t].find((x) => x.value === s)?.label ?? s;

export const BALL_HOLDER_LABEL: Record<string, string> = {
  bd: "BD", legal: "Legal", klien: "Klien", pmo: "PMO", bm: "BM",
};

export const MBR_TYPE_LABEL: Record<MbrType, string> = { reguler: "Reguler", ps: "PS", proman: "Proman" };

/** Checklist Project Overview Document (handbook supaya PMO sekunder bisa take over). */
export const POD_CHECKLIST: { key: string; label: string }[] = [
  { key: "awal_project_join", label: "Awal project join" },
  { key: "info_klien", label: "Info Klien" },
  { key: "stakeholders", label: "Stakeholders Management" },
  { key: "cut_off", label: "Cut Off Period" },
  { key: "cara_payroll", label: "Cara Payroll" },
  { key: "cara_invoicing", label: "Cara Invoicing" },
  { key: "syarat_ketentuan", label: "Syarat & Ketentuan Klien" },
];

export const CSAT_TIP =
  "CSAT baik = service memuaskan. Achieved dengan daily activity & deliver keinginan klien dengan baik.";

// ---------------------------------------------------------------------
// Siklus mingguan
// ---------------------------------------------------------------------

export interface WeekCycle {
  /** Jumat update yang relevan. Sabtu–Senin: Jumat kemarin. Selasa–Jumat: Jumat minggu ini. */
  friday: string;
  /** Senin Weekly Meeting (Jumat + 3). */
  meeting: string;
  /** Periode minggu yang dilaporkan (Senin–Jumat). */
  periodStart: string;
  /** Update yang dihitung "Jumat ini": dari Selasa sebelum Jumat sampai Senin meeting. */
  windowStart: string;
  windowEnd: string;
  /** Hari ini Jumat/Sabtu/Minggu/Senin → seharusnya update sudah masuk. */
  dueNow: boolean;
}

export function weekCycle(today: string): WeekCycle {
  const wd = weekday(today);
  // jarak ke Jumat: Sab(6)→-1, Min(0)→-2, Sen(1)→-3, Sel(2)→+3, Rab→+2, Kam→+1, Jum→0
  const offset = wd === 6 ? -1 : wd === 0 ? -2 : wd === 1 ? -3 : 5 - wd;
  const friday = addDays(today, offset);
  return {
    friday,
    meeting: addDays(friday, 3),
    periodStart: addDays(friday, -4),
    windowStart: addDays(friday, -3),
    windowEnd: addDays(friday, 3),
    dueNow: wd === 5 || wd === 6 || wd === 0 || wd === 1,
  };
}

const inWindow = (date: string, w: WeekCycle) => date >= w.windowStart && date <= w.windowEnd;

/** Tanggal update terakhir Invoice Tracker per klien (log + baris invoice). */
export function lastInvoiceUpdate(v2: V2Data, clientId: string): string | null {
  let last: string | null = null;
  for (const u of v2.invoiceUpdates) if (u.client_id === clientId && (!last || u.update_date > last)) last = u.update_date;
  for (const i of v2.invoices) {
    const d = wibDate(i.updated_at);
    if (i.client_id === clientId && (!last || d > last)) last = d;
  }
  return last;
}

/** Tanggal update terakhir Fulfillment AMS per klien. */
export function lastFulfillmentUpdate(v2: V2Data, clientId: string): string | null {
  let last: string | null = null;
  for (const r of [...v2.positions, ...v2.candidates]) {
    const d = wibDate(r.updated_at);
    if (r.client_id === clientId && (!last || d > last)) last = d;
  }
  return last;
}

/** Klien punya pipeline aktif (posisi open / kandidat belum selesai) → wajib update mingguan. */
export function hasActivePipeline(v2: V2Data, clientId: string): boolean {
  return (
    v2.positions.some((p) => p.client_id === clientId && p.status === "open") ||
    v2.candidates.some((c) => c.client_id === clientId && c.stage !== "injected" && c.stage !== "dropped")
  );
}

export interface DocsStatus {
  podOk: boolean;
  pcaOk: boolean;
  missing: string[];
}

export interface FridayChecklist {
  invoice: boolean;
  invoiceLast: string | null;
  fulfillment: boolean;
  fulfillmentLast: string | null;
  docs: DocsStatus;
  ready: boolean;
}

export function fridayChecklist(
  data: Pick<AppData, "v2" | "projects">,
  clientId: string,
  today: string,
): FridayChecklist {
  const w = weekCycle(today);
  const invoiceLast = lastInvoiceUpdate(data.v2, clientId);
  const fulfillmentLast = lastFulfillmentUpdate(data.v2, clientId);
  const invoice = invoiceLast !== null && inWindow(invoiceLast, w);
  const fulfillment = !hasActivePipeline(data.v2, clientId) || (fulfillmentLast !== null && inWindow(fulfillmentLast, w));
  const docs = docsStatus(data, clientId, today);
  return { invoice, invoiceLast, fulfillment, fulfillmentLast, docs, ready: invoice && fulfillment && docs.podOk && docs.pcaOk };
}

/** Status update per PMO untuk header Control Tower. */
export function pmoUpdateStatus(data: AppData, today: string, clients: Client[]) {
  const pmos = data.users.filter((u) => u.role === "member" && u.active);
  const ids = new Set(clients.map((c) => c.id));
  return pmos
    .map((u: AppUser) => {
      const mine = data.assignments
        .filter(
          (a) =>
            a.user_id === u.id &&
            ids.has(a.client_id) &&
            (a.role_assignment ?? "main") === "main" && // backup tidak wajib update
            a.start_date <= today &&
            (!a.end_date || a.end_date >= today),
        )
        .map((a) => a.client_id);
      const notReady = mine.filter((cid) => {
        const c = fridayChecklist(data, cid, today);
        return !c.invoice || !c.fulfillment;
      });
      return { user: u, clients: mine.length, updated: mine.length > 0 && notReady.length === 0, notReady };
    })
    .filter((r) => r.clients > 0);
}

// ---------------------------------------------------------------------
// Invoice & Capital Multiplier
// ---------------------------------------------------------------------

export interface InvoiceEval {
  /** Status tampilan (menunggu pembayaran lewat due date → Overdue). */
  status: PaymentStatus;
  /** Selisih hari tanggal gajian → invoice dikirim. */
  sendLagDays: number | null;
  sentOnTime: boolean | null;
  pastDue: boolean;
  daysWaiting: number | null;
  /** Tricky client (mis. Danone) menunggu BAST/GR lebih dari X hari. */
  bastWarning: boolean;
  /** Invoice dihitung on time untuk Capital Multiplier: dikirim tepat waktu & dibayar ≤ due date. */
  onTime: boolean | null;
  disbursementDiff: number | null;
}

export function evaluateInvoice(inv: Invoice, client: Client | undefined, today: string): InvoiceEval {
  const maxSend = client?.invoice_max_send_days ?? 3;
  const warnDays = client?.bast_gr_warning_days ?? 14;
  const sendLagDays =
    inv.payroll_date && inv.invoice_sent_date ? diffDays(inv.payroll_date, inv.invoice_sent_date) : null;
  let sentOnTime: boolean | null = sendLagDays === null ? null : sendLagDays <= maxSend;
  if (sentOnTime === null && inv.payroll_date && !inv.invoice_sent_date && diffDays(inv.payroll_date, today) > maxSend) {
    sentOnTime = false;
  }
  const paid = inv.payment_status === "sudah_dibayar";
  const pastDue = inv.due_date
    ? paid
      ? !!inv.paid_date && inv.paid_date > inv.due_date
      : today > inv.due_date
    : false;
  let status = inv.payment_status;
  if (!paid && status !== "belum_kirim" && pastDue) status = "overdue";
  const waiting = inv.payment_status === "menunggu_bast_gr" || inv.payment_status === "menunggu_pembayaran";
  const daysWaiting = waiting ? diffDays(inv.status_changed_on, today) : null;
  const bastWarning =
    inv.payment_status === "menunggu_bast_gr" && (daysWaiting ?? 0) > warnDays;
  let onTime: boolean | null = null;
  if (sentOnTime === false || pastDue) onTime = false;
  else if (paid && sentOnTime) onTime = true;
  const disbursementDiff =
    inv.est_disbursement_amount !== null && inv.paid_amount !== null
      ? inv.paid_amount - inv.est_disbursement_amount
      : null;
  return { status, sendLagDays, sentOnTime, pastDue, daysWaiting, bastWarning, onTime, disbursementDiff };
}

export interface CapitalMultiplier {
  client: Client;
  invoices: number;
  onTime: number;
  late: number;
  pending: number;
  /** % on time dari invoice yang sudah bisa dinilai. */
  value: number | null;
  bastPending: number;
}

/** Capital Multiplier per klien untuk periode invoice `month` (KPI-05). */
export function capitalMultiplier(v2: V2Data, clients: Client[], month: string, today: string): CapitalMultiplier[] {
  return clients.map((client) => {
    const invs = v2.invoices.filter((i) => i.client_id === client.id && i.invoice_period === month);
    let onTime = 0, late = 0, pending = 0, bastPending = 0;
    for (const i of invs) {
      const e = evaluateInvoice(i, client, today);
      if (e.onTime === true) onTime++;
      else if (e.onTime === false) late++;
      else pending++;
      if (i.payment_status === "menunggu_bast_gr") bastPending++;
    }
    const judged = onTime + late;
    return { client, invoices: invs.length, onTime, late, pending, bastPending, value: judged ? (onTime / judged) * 100 : null };
  });
}

/** Estimasi disbursement vs aktual per tanggal (harian). */
export function dailyDisbursement(invoices: Invoice[]) {
  const map = new Map<string, { est: number; actual: number }>();
  for (const i of invoices) {
    if (i.est_disbursement_date && i.est_disbursement_amount !== null) {
      const r = map.get(i.est_disbursement_date) ?? { est: 0, actual: 0 };
      r.est += i.est_disbursement_amount;
      map.set(i.est_disbursement_date, r);
    }
    if (i.paid_date && i.paid_amount !== null) {
      const r = map.get(i.paid_date) ?? { est: 0, actual: 0 };
      r.actual += i.paid_amount;
      map.set(i.paid_date, r);
    }
  }
  return [...map.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, r]) => ({ date, ...r, diff: r.actual - r.est }));
}

// ---------------------------------------------------------------------
// Fulfillment AMS
// ---------------------------------------------------------------------

export const STALE_DAYS = 7;

export interface CandidateFlags {
  /** Tidak pindah stage sejak Jumat lalu (≥ 7 hari). */
  stale: boolean;
  daysInStage: number;
  /** Sudah Join tapi belum di-inject ke AMS. */
  notInjected: boolean;
}

export function candidateFlags(c: AmsCandidate, today: string): CandidateFlags {
  const daysInStage = diffDays(wibDate(c.stage_changed_at), today);
  const done = c.stage === "injected" || c.stage === "dropped";
  return {
    stale: !done && daysInStage >= STALE_DAYS,
    daysInStage,
    notInjected: c.stage === "join" && !c.injected_to_ams,
  };
}

export const isFilled = (c: AmsCandidate) => c.stage === "join" || c.stage === "injected";

export interface FulfillmentRate {
  client: Client;
  requested: number;
  filled: number;
  value: number | null;
}

/** Worker Fulfillment Rate per klien: posisi dengan needed-by di `month` (KPI-06), otomatis dari board. */
export function fulfillmentRates(
  v2: V2Data,
  clients: Client[],
  month: string,
  evalDate: string,
): FulfillmentRate[] {
  return clients.map((client) => {
    const positions = v2.positions.filter(
      (p) => p.client_id === client.id && p.status !== "cancelled" && monthOf(p.needed_by_date) === month,
    );
    let requested = 0, filled = 0;
    for (const p of positions) {
      const need = Math.max(0, p.qty_requested - p.qty_cancelled);
      const got = v2.candidates.filter(
        (c) => c.position_id === p.id && isFilled(c) && (!c.join_date || c.join_date <= evalDate),
      ).length;
      requested += need;
      filled += Math.min(got, need);
    }
    return { client, requested, filled, value: requested ? (filled / requested) * 100 : null };
  });
}

export function positionFill(p: AmsPosition, candidates: AmsCandidate[]) {
  const need = Math.max(0, p.qty_requested - p.qty_cancelled);
  const filled = candidates.filter((c) => c.position_id === p.id && isFilled(c)).length;
  return { need, filled };
}

// ---------------------------------------------------------------------
// CSAT & Pulse Check
// ---------------------------------------------------------------------

export const SURVEY_REMINDER_DAYS = 7;

/** Link sudah dikirim ≥ 7 hari dan belum diisi → "Perlu Reminder ke Klien". */
export function surveyNeedsReminder(s: ClientSurvey, today: string): boolean {
  return s.status === "belum_isi" && !!s.link_sent_date && diffDays(s.link_sent_date, today) >= SURVEY_REMINDER_DAYS;
}

export const surveyPeriodOf = (type: ClientSurvey["survey_type"], month: string) =>
  type === "csat" ? quarterLabelOf(month) : month;

// ---------------------------------------------------------------------
// PKS
// ---------------------------------------------------------------------

export const PKS_REMINDER_DAYS = 90;

export interface PksFlag {
  record: PksRecord;
  daysLeft: number;
  text: string;
}

/** PKS fully signed yang berakhir ≤ 90 hari lagi dan belum ada proses perpanjangan. */
export function pksH90Flags(v2: V2Data, today: string, clientIds?: Set<string>): PksFlag[] {
  const out: PksFlag[] = [];
  for (const r of v2.pks) {
    if (clientIds && !clientIds.has(r.client_id)) continue;
    if (r.status !== "fully_signed" || !r.end_date || r.extend_decision === "tidak") continue;
    const daysLeft = diffDays(today, r.end_date);
    if (daysLeft > PKS_REMINDER_DAYS || daysLeft < -30) continue;
    const renewal = v2.pks.some(
      (x) =>
        x.id !== r.id &&
        x.pks_type === "perpanjangan" &&
        x.client_id === r.client_id &&
        (x.project_id ?? null) === (r.project_id ?? null) &&
        x.created_at >= r.created_at,
    );
    if (renewal) continue;
    out.push({
      record: r,
      daysLeft,
      text: daysLeft >= 0 ? `PKS berakhir H-${daysLeft}: mulai follow up perpanjangan` : `PKS sudah lewat ${-daysLeft} hari`,
    });
  }
  return out;
}

/** PKS terakhir per project (by updated_at). */
export function latestPksByProject(v2: V2Data): Map<string, PksRecord> {
  const m = new Map<string, PksRecord>();
  for (const r of v2.pks) {
    if (!r.project_id) continue;
    const cur = m.get(r.project_id);
    if (!cur || r.updated_at > cur.updated_at) m.set(r.project_id, r);
  }
  return m;
}

// ---------------------------------------------------------------------
// Kontrak worker
// ---------------------------------------------------------------------

/** Worker sedang bekerja pada `date`. */
export function isWorking(w: WorkerContract, date: string): boolean {
  if (w.work_status === "selesai") return false;
  if (w.work_status === "bekerja") return true;
  return !!w.start_date && w.start_date <= date && (!w.end_date || w.end_date >= date);
}

/** RED FLAG: worker bekerja tanpa kontrak yang sudah ditandatangani. */
export const workingWithoutContract = (w: WorkerContract, date: string) => isWorking(w, date) && w.sign_status !== "sudah";

// ---------------------------------------------------------------------
// POD & PCA
// ---------------------------------------------------------------------

export type PodStatus = "ada" | "belum_ada" | "perlu_update";
export const POD_STATUS_LABEL: Record<PodStatus, string> = {
  ada: "Ada", belum_ada: "Belum Ada", perlu_update: "Perlu Update",
};

export type PcaStatus = "sudah_assess" | "belum_assess" | "jatuh_tempo";
export const PCA_STATUS_LABEL: Record<PcaStatus, string> = {
  sudah_assess: "Sudah Assess", belum_assess: "Belum Assess", jatuh_tempo: "Jatuh Tempo",
};

const latestDoc = (docs: ProjectDocument[], projectId: string, type: ProjectDocument["doc_type"]) =>
  docs
    .filter((d) => d.project_id === projectId && d.doc_type === type)
    .sort((a, b) =>
      (b.assessed_date ?? b.updated_at).localeCompare(a.assessed_date ?? a.updated_at) || b.updated_at.localeCompare(a.updated_at),
    )[0];

export function podStatus(docs: ProjectDocument[], projectId: string) {
  const doc = latestDoc(docs, projectId, "pod");
  const done = doc ? POD_CHECKLIST.filter((c) => doc.checklist?.[c.key]).length : 0;
  let status: PodStatus = "belum_ada";
  if (doc && doc.file_path) status = doc.needs_update ? "perlu_update" : "ada";
  return { doc, status, checklistDone: done, checklistTotal: POD_CHECKLIST.length };
}

/** PCA: saat join project, lalu 3 bulan setelahnya, kemudian tiap 6 bulan. */
export function pcaStatus(docs: ProjectDocument[], project: Project, today: string) {
  const all = docs.filter((d) => d.project_id === project.id && d.doc_type === "pca" && d.assessed_date);
  const doc = latestDoc(docs, project.id, "pca");
  let nextDue: string;
  if (!doc || !doc.assessed_date) nextDue = addDays(project.start_date, 14);
  else if (doc.next_due_date) nextDue = doc.next_due_date;
  else nextDue = addMonthsToDate(doc.assessed_date, all.length <= 1 ? 3 : 6);
  let status: PcaStatus;
  if (!doc) status = today >= nextDue ? "jatuh_tempo" : "belum_assess";
  else status = today >= nextDue ? "jatuh_tempo" : "sudah_assess";
  return { doc, status, nextDue };
}

function addMonthsToDate(date: string, n: number): string {
  const target = addMonths(monthOf(date), n);
  const day = Math.min(Number(date.slice(8, 10)), Number(lastDayOfMonth(target).slice(8, 10)));
  return `${target}-${String(day).padStart(2, "0")}`;
}

export const activeProjectsOf = (projects: Project[], clientId: string, date: string) =>
  projects.filter(
    (p) => p.client_id === clientId && p.status === "ongoing" && p.start_date <= date && (!p.end_date || p.end_date >= date),
  );

export function docsStatus(data: Pick<AppData, "v2" | "projects">, clientId: string, today: string): DocsStatus {
  const missing: string[] = [];
  let podOk = true, pcaOk = true;
  for (const p of activeProjectsOf(data.projects, clientId, today)) {
    if (podStatus(data.v2.documents, p.id).status !== "ada") {
      podOk = false;
      missing.push(`POD ${p.name}`);
    }
    if (pcaStatus(data.v2.documents, p, today).status !== "sudah_assess") {
      pcaOk = false;
      missing.push(`PCA ${p.name}`);
    }
  }
  return { podOk, pcaOk, missing };
}

// ---------------------------------------------------------------------
// MBR
// ---------------------------------------------------------------------

export const MBR_DUE_DAY: Record<MbrType, number> = { ps: 5, proman: 8, reguler: 8 };

export interface MbrRequirement {
  client: Client;
  type: MbrType;
  dueDate: string;
  method: "online" | "offline";
  report: MbrReport | undefined;
  sentOnTime: boolean | null;
}

/** MBR wajib untuk bulan laporan `month` (dikirim bulan berikutnya, paling lambat tgl 8; Sony PS tgl 5). */
export function mbrRequirements(v2: V2Data, clients: Client[], month: string): MbrRequirement[] {
  const next = addMonths(month, 1);
  const out: MbrRequirement[] = [];
  for (const client of clients) {
    const types = client.mbr_types?.length ? client.mbr_types : (["reguler"] as MbrType[]);
    for (const type of types) {
      const dueDate = `${next}-${String(MBR_DUE_DAY[type]).padStart(2, "0")}`;
      const report = v2.mbrReports.find((r) => r.client_id === client.id && r.period_month === month && r.mbr_type === type);
      const sentOnTime = report?.status === "terkirim" && report.sent_date ? report.sent_date <= dueDate : null;
      out.push({ client, type, dueDate, method: client.mbr_offline ? "offline" : "online", report, sentOnTime });
    }
  }
  return out;
}

// ---------------------------------------------------------------------
// KPI Project klien & RAG
// ---------------------------------------------------------------------

export function projectKpiRag(k: ClientProjectKpi): Rag | null {
  if (k.rag) return k.rag;
  if (k.target_value === null || k.actual_value === null || k.target_value === 0) return null;
  const ratio = k.higher_is_better ? k.actual_value / k.target_value : k.target_value / k.actual_value;
  if (ratio >= 1) return "green";
  if (ratio >= 0.9) return "amber";
  return "red";
}

export interface ClientFlag {
  level: "red" | "amber";
  text: string;
}

/** Semua red flag / warning satu klien untuk Control Tower. */
export function clientFlags(data: Pick<AppData, "v2" | "projects" | "clients">, client: Client, today: string): ClientFlag[] {
  const v2 = data.v2;
  const flags: ClientFlag[] = [];
  const contracts = v2.contracts.filter((w) => w.client_id === client.id && workingWithoutContract(w, today));
  if (contracts.length)
    flags.push({ level: "red", text: `WORKER BEKERJA TANPA KONTRAK: ${contracts.map((w) => w.worker_name).join(", ")}` });
  for (const inv of v2.invoices.filter((i) => i.client_id === client.id)) {
    const e = evaluateInvoice(inv, client, today);
    if (e.status === "overdue") flags.push({ level: "red", text: `Invoice ${inv.invoice_period} overdue` });
    if (e.bastWarning)
      flags.push({ level: "amber", text: `Invoice ${inv.invoice_period}: Pending klien (BAST/GR ${e.daysWaiting} hari), capital multiplier akan mundur` });
  }
  const cands = v2.candidates.filter((c) => c.client_id === client.id);
  const stale = cands.filter((c) => candidateFlags(c, today).stale);
  if (stale.length) flags.push({ level: "red", text: `${stale.length} kandidat tidak bergerak sejak Jumat lalu` });
  const notInj = cands.filter((c) => candidateFlags(c, today).notInjected);
  if (notInj.length) flags.push({ level: "amber", text: `${notInj.length} kandidat Join belum di-inject ke AMS` });
  for (const s of v2.surveys.filter((s) => s.client_id === client.id && surveyNeedsReminder(s, today)))
    flags.push({ level: "amber", text: `${s.survey_type === "csat" ? "CSAT" : "Pulse Check"} ${s.period}: Perlu Reminder ke Klien` });
  for (const f of pksH90Flags(v2, today, new Set([client.id]))) flags.push({ level: "amber", text: f.text });
  for (const k of v2.projectKpis.filter((k) => k.client_id === client.id && k.period === monthOf(today)))
    if (projectKpiRag(k) === "red") flags.push({ level: "red", text: `KPI project "${k.name}" merah` });
  return flags;
}

/** RAG otomatis (saran) dari flag; PMO/BM bisa menimpa di Control Tower. */
export function suggestedRag(flags: ClientFlag[]): Rag {
  if (flags.some((f) => f.level === "red")) return "red";
  if (flags.length) return "amber";
  return "green";
}
