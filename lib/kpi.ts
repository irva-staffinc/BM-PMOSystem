// Perhitungan KPI sesuai SPEC.md §3 dan aturan status §5.
// Semua tanggal berupa string "YYYY-MM-DD" dalam WIB (Asia/Jakarta).

import type { Client, Project, ProgressEntry } from "./supabase";

// ---------------------------------------------------------------------
// Status
// ---------------------------------------------------------------------

export type Status = "on_track" | "at_risk" | "off_track" | "na";

export const STATUS_LABEL: Record<Status, string> = {
  on_track: "On Track",
  at_risk: "At Risk",
  off_track: "Off Track",
  na: "Tidak Berlaku",
};

/** Margin At Risk untuk KPI persentase, dalam poin persentase (D-06). */
export const AT_RISK_MARGIN = 10;

/** Aturan umum KPI persentase (SPEC §5.2). */
export function percentStatus(value: number | null, target: number, closed: boolean): Status {
  if (value === null) return "na";
  if (value >= target) return "on_track";
  if (closed) return "off_track";
  return value >= target - AT_RISK_MARGIN ? "at_risk" : "off_track";
}

/** Status keseluruhan (SPEC §5.4). KPI "Tidak Berlaku" diabaikan. */
export function rollup(statuses: Status[]): Status {
  const s = statuses.filter((x) => x !== "na");
  if (s.length === 0) return "na";
  if (s.includes("off_track")) return "off_track";
  if (s.includes("at_risk")) return "at_risk";
  return "on_track";
}

// ---------------------------------------------------------------------
// Tanggal (WIB)
// ---------------------------------------------------------------------

const MONTHS_ID = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember",
];

const pad = (n: number) => String(n).padStart(2, "0");

export function todayWIB(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export const monthOf = (date: string) => date.slice(0, 7);
export const dayOf = (date: string) => Number(date.slice(8, 10));

export function lastDayOfMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return `${month}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}`;
}

export function addMonths(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}`;
}

export function addDays(date: string, n: number): string {
  const t = new Date(`${date}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}

export function diffDays(from: string, to: string): number {
  return Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000,
  );
}

export function formatMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return `${MONTHS_ID[m - 1]} ${y}`;
}

export function formatDate(date: string): string {
  const [y, m, d] = date.slice(0, 10).split("-").map(Number);
  return `${d} ${MONTHS_ID[m - 1].slice(0, 3)} ${y}`;
}

export interface Period {
  label: string;
  start: string;
  end: string;
  /** Hari ini untuk periode berjalan, hari terakhir untuk periode tertutup. */
  evalDate: string;
  closed: boolean;
}

function makePeriod(label: string, start: string, end: string, today: string): Period {
  const closed = end < today;
  return { label, start, end, closed, evalDate: closed ? end : today < start ? start : today };
}

export function monthPeriod(month: string, today: string): Period {
  return makePeriod(formatMonth(month), `${month}-01`, lastDayOfMonth(month), today);
}

export function quarterPeriod(month: string, today: string): Period {
  const [y, m] = month.split("-").map(Number);
  const q = Math.floor((m - 1) / 3) + 1;
  const startMonth = `${y}-${pad((q - 1) * 3 + 1)}`;
  return makePeriod(`Q${q} ${y}`, `${startMonth}-01`, lastDayOfMonth(addMonths(startMonth, 2)), today);
}

// ---------------------------------------------------------------------
// Definisi KPI
// ---------------------------------------------------------------------

export interface KpiDefinition {
  id: number;
  code: string;
  name: string;
  period: "monthly" | "quarterly";
  target: string;
  /** Jenis entri yang bisa diisi lewat "Tambah Progres". Kosong = tidak ada entri manual. */
  eventTypes: { value: string; label: string }[];
  valueLabel?: string;
  textLabel?: string;
  textOptions?: string[];
  needsProject?: boolean;
  needsWorker?: boolean;
}

export const KPI_DEFINITIONS: KpiDefinition[] = [
  {
    id: 1, code: "KPI-01", name: "CSAT Score min. 8", period: "quarterly", target: "Setiap klien ≥ 8,0",
    eventTypes: [{ value: "csat_score_received", label: "Skor CSAT diterima" }],
    valueLabel: "Skor CSAT (1–10)",
  },
  {
    id: 2, code: "KPI-02", name: "PKS Project Ongoing", period: "quarterly", target: "100%",
    eventTypes: [{ value: "pks_update", label: "Update PKS" }],
    textLabel: "Status PKS", textOptions: ["draft", "in_review", "signed", "terminated"],
    needsProject: true,
  },
  {
    id: 3, code: "KPI-03", name: "Contract Compliance Worker", period: "monthly", target: "100%",
    eventTypes: [{ value: "worker_contract_update", label: "Update kontrak worker" }],
    textLabel: "Status kontrak", textOptions: ["signed", "unsigned", "expired"],
    needsWorker: true,
  },
  {
    id: 4, code: "KPI-04", name: "Monthly Pulse Check", period: "monthly", target: "100%",
    eventTypes: [{ value: "pulse_check_received", label: "Pulse check diterima" }],
    textLabel: "Bulan yang dinilai (YYYY-MM)",
  },
  {
    id: 5, code: "KPI-05", name: "Capital Multiplier", period: "monthly", target: "TBD (D-01)",
    eventTypes: [{ value: "capital_multiplier_actual", label: "Realisasi capital multiplier" }],
    valueLabel: "Nilai aktual",
  },
  {
    id: 6, code: "KPI-06", name: "Worker Fulfillment Rate", period: "monthly", target: "≥ 90% (usulan, D-10)",
    eventTypes: [
      { value: "position_requested", label: "Permintaan posisi" },
      { value: "position_filled", label: "Posisi terisi" },
      { value: "position_cancelled", label: "Permintaan dibatalkan" },
    ],
    valueLabel: "Jumlah posisi", textLabel: "Nama posisi", needsProject: true,
  },
  {
    id: 7, code: "KPI-07", name: "Project Overview Document", period: "monthly", target: "100%",
    eventTypes: [{ value: "project_overview_uploaded", label: "Upload Project Overview" }],
    textLabel: "Versi dokumen", needsProject: true,
  },
  {
    id: 8, code: "KPI-08", name: "Project Complexity Assessment", period: "monthly", target: "100%",
    eventTypes: [{ value: "complexity_assessed", label: "Complexity assessment" }],
    textLabel: "Tingkat kompleksitas", textOptions: ["Low", "Medium", "High"], needsProject: true,
  },
  {
    id: 9, code: "KPI-09", name: "Monthly Business Report", period: "monthly", target: "Submit ≤ tgl 8",
    eventTypes: [],
  },
];

export function kpiById(id: number): KpiDefinition | undefined {
  return KPI_DEFINITIONS.find((d) => d.id === id);
}

export function eventTypeLabel(eventType: string): string {
  for (const d of KPI_DEFINITIONS) {
    const t = d.eventTypes.find((x) => x.value === eventType);
    if (t) return t.label;
  }
  return eventType;
}

// ---------------------------------------------------------------------
// Helper entri
// ---------------------------------------------------------------------

/** Entri yang dihitung di dashboard (provisional): submitted + verified (D-07). */
export const countsForDashboard = (e: ProgressEntry) =>
  e.status === "submitted" || e.status === "verified";

const inRange = (date: string, p: Period) => date >= p.start && date <= p.end;

/** Entri valid terakhir per kunci dengan event_date ≤ evalDate (carry-forward, SPEC §2.2). */
function latestBy(
  entries: ProgressEntry[],
  key: (e: ProgressEntry) => string | null,
  evalDate: string,
): Map<string, ProgressEntry> {
  const out = new Map<string, ProgressEntry>();
  for (const e of entries) {
    const k = key(e);
    if (!k || e.event_date > evalDate) continue;
    const cur = out.get(k);
    if (
      !cur ||
      e.event_date > cur.event_date ||
      (e.event_date === cur.event_date && e.created_at > cur.created_at)
    ) {
      out.set(k, e);
    }
  }
  return out;
}

const isActiveProject = (p: Project, evalDate: string) =>
  p.status === "ongoing" && p.start_date <= evalDate && (!p.end_date || p.end_date >= evalDate);

const pct = (n: number, d: number) => (d === 0 ? null : (n / d) * 100);
const fmtPct = (v: number | null) => (v === null ? "N/A" : `${v.toFixed(1).replace(".", ",")}%`);
const fmtNum = (v: number, digits = 2) => v.toFixed(digits).replace(".", ",");

// ---------------------------------------------------------------------
// Perhitungan KPI
// ---------------------------------------------------------------------

export interface KpiInput {
  /** Bulan yang dilihat, "YYYY-MM". KPI kuartalan memakai kuartal dari bulan ini. */
  month: string;
  today: string;
  clients: Client[];
  projects: Project[];
  entries: ProgressEntry[];
}

export interface KpiResult {
  def: KpiDefinition;
  period: Period;
  value: number | null;
  display: string;
  status: Status;
  detail: string;
}

export interface ClientCsat {
  client: Client;
  average: number | null;
  responses: number;
  status: Status;
}

/** CSAT per klien aktif untuk kuartal dari `month` (KPI-01). */
export function csatByClient(input: KpiInput): ClientCsat[] {
  const period = quarterPeriod(input.month, input.today);
  const entries = input.entries.filter(
    (e) =>
      e.kpi_definition_id === 1 &&
      countsForDashboard(e) &&
      e.value_numeric !== null &&
      inRange(e.event_date, period),
  );
  return input.clients
    .filter((c) => c.status === "active")
    .map((client) => {
      const scores = entries.filter((e) => e.client_id === client.id).map((e) => e.value_numeric as number);
      const average = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null;
      let status: Status;
      if (average === null) status = period.closed ? "off_track" : "at_risk";
      else status = average >= 8 ? "on_track" : "off_track";
      return { client, average, responses: scores.length, status };
    });
}

/** Klien aktif yang belum submit pulse check untuk `month` (KPI-04). */
export function clientsWithoutPulse(input: KpiInput): Client[] {
  const submitted = new Set(
    input.entries
      .filter(
        (e) =>
          e.kpi_definition_id === 4 &&
          countsForDashboard(e) &&
          (e.value_text?.trim() || monthOf(e.event_date)) === input.month,
      )
      .map((e) => e.client_id),
  );
  return input.clients.filter((c) => c.status === "active" && !submitted.has(c.id));
}

/** Klien ter-flag pulse check (tanggal 20+ bulan berjalan, SPEC §6.1). */
export function pulseFlags(input: KpiInput): Client[] {
  if (input.month !== monthOf(input.today) || dayOf(input.today) < 20) return [];
  return clientsWithoutPulse(input);
}

export interface MbrCountdown {
  reportMonth: string;
  text: string;
  tone: "neutral" | "warning" | "danger";
}

/** Banner countdown MBR tanggal 1–8 (SPEC §6.3). V1 belum mencatat submit MBR. */
export function mbrCountdown(today: string): MbrCountdown | null {
  const day = dayOf(today);
  if (day > 8) return null;
  const reportMonth = addMonths(monthOf(today), -1);
  const label = `MBR ${formatMonth(reportMonth)}`;
  if (day === 8) return { reportMonth, text: `${label}: hari ini batas submit (23:59 WIB)`, tone: "danger" };
  return { reportMonth, text: `${label}: D-${8 - day}`, tone: day >= 6 ? "warning" : "neutral" };
}

export function computeKpis(input: KpiInput): KpiResult[] {
  const month = monthPeriod(input.month, input.today);
  const quarter = quarterPeriod(input.month, input.today);
  const entries = input.entries.filter(countsForDashboard);
  const byKpi = (id: number) => entries.filter((e) => e.kpi_definition_id === id);
  const def = (id: number) => kpiById(id) as KpiDefinition;
  const activeClients = input.clients.filter((c) => c.status === "active");
  const results: KpiResult[] = [];

  // KPI-01 CSAT
  {
    const rows = csatByClient(input);
    const ok = rows.filter((r) => r.average !== null && r.average >= 8).length;
    const below = rows.filter((r) => r.average !== null && r.average < 8).length;
    const noScore = rows.filter((r) => r.average === null).length;
    const value = pct(ok, rows.length);
    let status: Status = "na";
    if (rows.length > 0) {
      if (below > 0) status = "off_track";
      else if (noScore > 0) status = quarter.closed ? "off_track" : "at_risk";
      else status = "on_track";
    }
    results.push({
      def: def(1), period: quarter, value, status, display: fmtPct(value),
      detail: `${ok}/${rows.length} klien ≥ 8,0 · ${below} di bawah 8 · ${noScore} belum ada skor`,
    });
  }

  // KPI-02 PKS project ongoing (V1: valid = status terakhir "signed")
  {
    const projects = input.projects.filter((p) => isActiveProject(p, quarter.evalDate));
    const latest = latestBy(byKpi(2), (e) => e.project_id, quarter.evalDate);
    const valid = projects.filter((p) => latest.get(p.id)?.value_text?.trim().toLowerCase() === "signed").length;
    const value = pct(valid, projects.length);
    results.push({
      def: def(2), period: quarter, value, display: fmtPct(value),
      status: percentStatus(value, 100, quarter.closed),
      detail: `${valid}/${projects.length} project ongoing dengan PKS signed`,
    });
  }

  // KPI-03 Contract compliance (V1: belum ada tabel worker, penyebut = worker yang pernah dicatat)
  {
    const latest = latestBy(byKpi(3), (e) => e.worker_id, month.evalDate);
    const workers = [...latest.values()].filter((e) => e.value_text?.trim().toLowerCase() !== "expired");
    const compliant = workers.filter((e) => e.value_text?.trim().toLowerCase() === "signed").length;
    const value = pct(compliant, workers.length);
    results.push({
      def: def(3), period: month, value, display: fmtPct(value),
      status: percentStatus(value, 100, month.closed),
      detail: `${compliant}/${workers.length} worker tercatat compliant (parsial: dokumen wajib TBD, D-02)`,
    });
  }

  // KPI-04 Pulse check
  {
    const missing = clientsWithoutPulse(input).length;
    const total = activeClients.length;
    const value = pct(total - missing, total);
    let status: Status = "na";
    if (value !== null) {
      if (value >= 100) status = "on_track";
      else if (month.closed) status = "off_track";
      else if (input.month === monthOf(input.today) && dayOf(input.today) >= 20) status = "at_risk";
      else status = "on_track";
    }
    results.push({
      def: def(4), period: month, value, status, display: fmtPct(value),
      detail: `${total - missing}/${total} klien aktif sudah submit`,
    });
  }

  // KPI-05 Capital multiplier — menunggu keputusan D-01
  {
    const total = byKpi(5)
      .filter((e) => inRange(e.event_date, month))
      .reduce((a, e) => a + (e.value_numeric ?? 0), 0);
    results.push({
      def: def(5), period: month, value: null, status: "na", display: "Belum dikonfigurasi",
      detail: `Rumus menunggu keputusan D-01. Total aktual tercatat: ${fmtNum(total)}`,
    });
  }

  // KPI-06 Worker fulfillment (V1: bulan permintaan = event_date permintaan)
  {
    const inMonth = byKpi(6).filter((e) => inRange(e.event_date, month));
    const sum = (type: string) =>
      inMonth.filter((e) => e.event_type === type).reduce((a, e) => a + (e.value_numeric ?? 0), 0);
    const requested = Math.max(0, sum("position_requested") - sum("position_cancelled"));
    const filled = Math.min(sum("position_filled"), requested);
    const value = pct(filled, requested);
    results.push({
      def: def(6), period: month, value, display: fmtPct(value),
      status: percentStatus(value, 90, month.closed),
      detail: `${fmtNum(filled, 0)}/${fmtNum(requested, 0)} posisi terisi`,
    });
  }

  // KPI-07 & KPI-08 — project aktif (lewat masa tenggang 14 hari) yang punya entri
  for (const id of [7, 8]) {
    const cutoff = addDays(month.evalDate, -14);
    const projects = input.projects.filter(
      (p) => isActiveProject(p, month.evalDate) && p.start_date < cutoff,
    );
    const done = new Set(
      byKpi(id).filter((e) => e.event_date <= month.evalDate && e.project_id).map((e) => e.project_id as string),
    );
    const ok = projects.filter((p) => done.has(p.id)).length;
    const value = pct(ok, projects.length);
    results.push({
      def: def(id), period: month, value, display: fmtPct(value),
      status: percentStatus(value, 100, month.closed),
      detail: `${ok}/${projects.length} project aktif ${id === 7 ? "punya dokumen" : "sudah di-assess"}`,
    });
  }

  // KPI-09 MBR untuk bulan yang dilihat (deadline tgl 8 bulan berikutnya)
  {
    const next = addMonths(input.month, 1);
    const dueStart = `${next}-01`;
    const deadline = `${next}-08`;
    let status: Status;
    let display: string;
    let detail: string;
    if (input.today < dueStart) {
      status = "na";
      display = "Belum jatuh tempo";
      detail = `Draft dibuat ${formatDate(dueStart)}, deadline ${formatDate(deadline)}`;
    } else if (input.today <= deadline) {
      const left = diffDays(input.today, deadline);
      status = dayOf(input.today) <= 5 ? "on_track" : "at_risk";
      display = left === 0 ? "Hari ini" : `D-${left}`;
      detail = `Deadline ${formatDate(deadline)} 23:59 WIB`;
    } else {
      status = "off_track";
      display = "Lewat deadline";
      detail = "V1 belum mencatat submit MBR, jadi status mengikuti tanggal saja";
    }
    results.push({ def: def(9), period: month, value: null, status, display, detail });
  }

  return results.sort((a, b) => a.def.id - b.def.id);
}
