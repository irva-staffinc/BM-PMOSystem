// Perhitungan KPI sesuai SPEC.md §3 dan aturan status §5.
// Semua tanggal berupa string "YYYY-MM-DD" dalam WIB (Asia/Jakarta).

import { EMPTY_V2, type Client, type Project, type ProgressEntry, type V2Data } from "./supabase";
import {
  capitalMultiplier, fulfillmentRates, latestPksByProject, mbrRequirements, pcaStatus, podStatus, isWorking,
} from "./v2";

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

// Helper tanggal dipindah ke ./dates (dipakai juga oleh ./v2).
export * from "./dates";
import {
  addDays, dayOf, formatDate, formatMonth, monthOf, monthPeriod, quarterLabelOf, quarterPeriod,
  addMonths, type Period,
} from "./dates";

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
    id: 5, code: "KPI-05", name: "Capital Multiplier", period: "monthly", target: "100% invoice on time",
    eventTypes: [],
  },
  {
    id: 6, code: "KPI-06", name: "Worker Fulfillment Rate", period: "monthly", target: "≥ 90%",
    // V2: otomatis dari board Fulfillment AMS, tidak ada input manual.
    eventTypes: [],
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

/** Jenis entri V1 yang di V2 tidak lagi diisi manual (tetap tampil di riwayat). */
const LEGACY_EVENT_LABEL: Record<string, string> = {
  capital_multiplier_actual: "Realisasi capital multiplier (V1)",
  position_requested: "Permintaan posisi (V1)",
  position_filled: "Posisi terisi (V1)",
  position_cancelled: "Permintaan dibatalkan (V1)",
};

export function eventTypeLabel(eventType: string): string {
  if (LEGACY_EVENT_LABEL[eventType]) return LEGACY_EVENT_LABEL[eventType];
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
  /** Data V2 (Invoice, board AMS, survey, PKS, kontrak, POD/PCA, MBR). */
  v2?: V2Data;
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
  const qLabel = quarterLabelOf(input.month);
  const surveys = (input.v2 ?? EMPTY_V2).surveys.filter(
    (s) => s.survey_type === "csat" && s.period === qLabel && s.status === "sudah_isi" && s.score !== null,
  );
  return input.clients
    .filter((c) => c.status === "active")
    .map((client) => {
      const scores = [
        ...entries.filter((e) => e.client_id === client.id).map((e) => e.value_numeric as number),
        ...surveys.filter((s) => s.client_id === client.id).map((s) => s.score as number),
      ];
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
  for (const s of (input.v2 ?? EMPTY_V2).surveys)
    if (s.survey_type === "pulse" && s.period === input.month && s.status === "sudah_isi") submitted.add(s.client_id);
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

  const v2 = input.v2 ?? EMPTY_V2;
  const clientIds = new Set(input.clients.map((c) => c.id));

  // KPI-02 PKS project ongoing: PKS terakhir "Fully Signed" & masih berlaku (V2), atau entri V1 "signed"
  {
    const projects = input.projects.filter((p) => isActiveProject(p, quarter.evalDate));
    const legacy = latestBy(byKpi(2), (e) => e.project_id, quarter.evalDate);
    const pks = latestPksByProject(v2);
    const isValid = (p: Project) => {
      const r = pks.get(p.id);
      if (r) return r.status === "fully_signed" && (!r.end_date || r.end_date >= quarter.evalDate);
      return legacy.get(p.id)?.value_text?.trim().toLowerCase() === "signed";
    };
    const valid = projects.filter(isValid).length;
    const value = pct(valid, projects.length);
    results.push({
      def: def(2), period: quarter, value, display: fmtPct(value),
      status: percentStatus(value, 100, quarter.closed),
      detail: `${valid}/${projects.length} project ongoing dengan PKS Fully Signed & berlaku`,
    });
  }

  // KPI-03 Contract compliance: worker yang bekerja harus sudah tanda tangan kontrak
  {
    const working = v2.contracts.filter((w) => clientIds.has(w.client_id) && isWorking(w, month.evalDate));
    const signed = working.filter((w) => w.sign_status === "sudah").length;
    const latest = latestBy(byKpi(3), (e) => e.worker_id, month.evalDate);
    const legacy = [...latest.values()].filter((e) => e.value_text?.trim().toLowerCase() !== "expired");
    const legacyOk = legacy.filter((e) => e.value_text?.trim().toLowerCase() === "signed").length;
    const total = working.length + legacy.length;
    const ok = signed + legacyOk;
    const value = pct(ok, total);
    const noContract = working.length - signed;
    results.push({
      def: def(3), period: month, value, display: fmtPct(value),
      status: noContract > 0 ? "off_track" : percentStatus(value, 100, month.closed),
      detail: `${ok}/${total} worker bekerja dengan kontrak signed${noContract ? ` · ${noContract} TANPA KONTRAK` : ""}`,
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
      detail: `${total - missing}/${total} klien aktif sudah isi pulse check`,
    });
  }

  // KPI-05 Capital multiplier: % invoice on time (kirim ≤ X hari dari gajian & dibayar ≤ due date)
  {
    const rows = capitalMultiplier(v2, activeClients, input.month, input.today);
    const onTime = rows.reduce((a, r) => a + r.onTime, 0);
    const late = rows.reduce((a, r) => a + r.late, 0);
    const pending = rows.reduce((a, r) => a + r.pending, 0);
    const bast = rows.reduce((a, r) => a + r.bastPending, 0);
    const value = pct(onTime, onTime + late);
    results.push({
      def: def(5), period: month, value, display: fmtPct(value),
      status: percentStatus(value, 100, month.closed && pending === 0),
      detail:
        `${onTime} on time · ${late} terlambat · ${pending} berjalan` +
        (bast ? ` · ${bast} pending BAST/GR klien (mempengaruhi capital multiplier)` : ""),
    });
  }

  // KPI-06 Worker fulfillment — otomatis dari board Fulfillment AMS (posisi dengan needed-by di bulan ini)
  {
    const rows = fulfillmentRates(v2, activeClients, input.month, month.evalDate);
    const requested = rows.reduce((a, r) => a + r.requested, 0);
    const filled = rows.reduce((a, r) => a + r.filled, 0);
    const value = pct(filled, requested);
    results.push({
      def: def(6), period: month, value, display: fmtPct(value),
      status: percentStatus(value, 90, month.closed),
      detail: `${filled}/${requested} posisi terisi (Join/Injected) dari board AMS`,
    });
  }

  // KPI-07 POD & KPI-08 PCA — project aktif (lewat masa tenggang 14 hari)
  for (const id of [7, 8]) {
    const cutoff = addDays(month.evalDate, -14);
    const projects = input.projects.filter(
      (p) => isActiveProject(p, month.evalDate) && p.start_date < cutoff,
    );
    const legacy = new Set(
      byKpi(id).filter((e) => e.event_date <= month.evalDate && e.project_id).map((e) => e.project_id as string),
    );
    const hasV2 = (p: Project) =>
      v2.documents.some((d) => d.project_id === p.id && d.doc_type === (id === 7 ? "pod" : "pca"));
    const ok = projects.filter((p) => {
      if (hasV2(p))
        return id === 7
          ? podStatus(v2.documents, p.id).status === "ada"
          : pcaStatus(v2.documents, p, month.evalDate).status === "sudah_assess";
      return legacy.has(p.id);
    }).length;
    const value = pct(ok, projects.length);
    results.push({
      def: def(id), period: month, value, display: fmtPct(value),
      status: percentStatus(value, 100, month.closed),
      detail: `${ok}/${projects.length} project aktif ${id === 7 ? "punya POD terbaru" : "PCA belum jatuh tempo"}`,
    });
  }

  // KPI-09 MBR untuk bulan yang dilihat (kirim ≤ tgl 8 bulan berikutnya; PS tgl 5)
  {
    const reqs = mbrRequirements(v2, activeClients, input.month);
    const next = addMonths(input.month, 1);
    const sentOk = reqs.filter((r) => r.sentOnTime === true).length;
    const late = reqs.filter(
      (r) => r.sentOnTime === false || (r.sentOnTime === null && input.today > r.dueDate),
    ).length;
    const value = pct(sentOk, reqs.length);
    let status: Status;
    let display: string;
    let detail = `${sentOk}/${reqs.length} MBR terkirim tepat waktu`;
    if (reqs.length === 0) {
      status = "na";
      display = "N/A";
    } else if (input.today < `${next}-01` && sentOk < reqs.length) {
      status = "na";
      display = "Belum jatuh tempo";
      detail = `Draft dibuat ${formatDate(`${next}-01`)}, deadline ${formatDate(`${next}-08`)}`;
    } else if (late > 0) {
      status = "off_track";
      display = fmtPct(value);
      detail += ` · ${late} terlambat`;
    } else if (sentOk === reqs.length) {
      status = "on_track";
      display = fmtPct(value);
    } else {
      status = dayOf(input.today) <= 5 ? "on_track" : "at_risk";
      display = fmtPct(value);
      detail += ` · deadline ${formatDate(`${next}-08`)}`;
    }
    results.push({ def: def(9), period: month, value, status, display, detail });
  }

  return results.sort((a, b) => a.def.id - b.def.id);
}
