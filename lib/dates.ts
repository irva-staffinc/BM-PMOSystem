// Helper tanggal. Semua tanggal berupa string "YYYY-MM-DD" dalam WIB (Asia/Jakarta).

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


/** 0 = Minggu … 5 = Jumat, 6 = Sabtu. */
export function weekday(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

/** Tanggal WIB dari timestamp ISO (timestamptz). */
export function wibDate(ts: string): string {
  return todayWIB(new Date(ts));
}

export function formatRupiah(v: number | null | undefined): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "—";
  return "Rp " + Math.round(v).toLocaleString("id-ID");
}

export function quarterLabelOf(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return `${y}-Q${Math.floor((m - 1) / 3) + 1}`;
}
