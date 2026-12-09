import { todayWIB } from "./dates";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// Diisi saat build dari env Vercel (lihat next.config.ts).
const SUPABASE_URL = process.env.SUPABASE_URL ?? "";
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY ?? "";

export const supabaseConfigured = SUPABASE_URL !== "" && SUPABASE_ANON_KEY !== "";

let client: SupabaseClient | null = null;

/** Klien Supabase untuk browser. Semua akses data dibatasi RLS (schema_v1.sql). */
export function getSupabase(): SupabaseClient {
  if (!supabaseConfigured) {
    throw new Error(
      "SUPABASE_URL dan SUPABASE_ANON_KEY belum diisi. Isi di Vercel > Settings > Environment Variables, lalu redeploy.",
    );
  }
  if (!client) {
    client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    });
  }
  return client;
}

// ---------------------------------------------------------------------
// Tipe data — sama dengan tabel di supabase/schema_v1.sql
// ---------------------------------------------------------------------

/**
 * Role di database: "admin" = Admin, "bm" = Business Manager (BM), "member" = PMO.
 * Admin dan BM punya hak yang sama (lihat private.is_admin di schema).
 */
export type Role = "admin" | "bm" | "member";

export const ROLE_LABEL: Record<Role, string> = {
  admin: "Admin",
  bm: "Business Manager (BM)",
  member: "PMO",
};

/** BM & Admin: lihat semua PMO, verifikasi, presentasi Control Tower. */
export const isManager = (u: Pick<AppUser, "role">) => u.role === "admin" || u.role === "bm";

export interface AppUser {
  id: string;
  auth_user_id: string | null;
  name: string;
  email: string;
  role: Role;
  active: boolean;
}

export type MbrType = "reguler" | "ps" | "proman";

export interface Client {
  id: string;
  name: string;
  industry: string | null;
  status: "active" | "inactive";
  // V2 (schema_v2.sql). Opsional supaya app tetap jalan sebelum schema_v2 dijalankan.
  requires_bast_gr?: boolean;
  bast_gr_warning_days?: number;
  invoice_max_send_days?: number;
  mbr_types?: MbrType[];
  mbr_offline?: boolean;
}

/** main = PMO utama (lihat + edit). secondary = PMO backup (hanya lihat). */
export type AssignmentRole = "main" | "secondary";

export interface ClientAssignment {
  id: string;
  client_id: string;
  user_id: string;
  start_date: string;
  end_date: string | null;
  /** Kosong jika schema_v3_access.sql belum dijalankan; dianggap "main". */
  role_assignment?: AssignmentRole | null;
}

export interface Project {
  id: string;
  client_id: string;
  name: string;
  status: "ongoing" | "closed";
  start_date: string;
  end_date: string | null;
}

export type EntryStatus = "draft" | "submitted" | "verified" | "rejected";

export interface ProgressEntry {
  id: string;
  kpi_definition_id: number;
  client_id: string;
  project_id: string | null;
  worker_id: string | null;
  event_type: string;
  event_date: string;
  value_numeric: number | null;
  value_text: string | null;
  notes: string | null;
  evidence_url: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
  status: EntryStatus;
  verified_by: string | null;
  verified_at: string | null;
}

// ---------------------------------------------------------------------
// Tipe data V2 — sama dengan tabel di supabase/schema_v2.sql
// ---------------------------------------------------------------------

interface Audit {
  id: string;
  client_id: string;
  created_by: string;
  created_at: string;
  updated_at: string;
  notes?: string | null;
}

export type PaymentStatus =
  | "belum_kirim"
  | "menunggu_bast_gr"
  | "menunggu_pembayaran"
  | "sudah_dibayar"
  | "overdue";

export interface Invoice extends Audit {
  project_id: string | null;
  invoice_number: string | null;
  invoice_period: string;
  payroll_date: string | null;
  po_received: boolean;
  po_date: string | null;
  invoice_sent_date: string | null;
  due_date: string | null;
  payment_status: PaymentStatus;
  status_changed_on: string;
  amount: number | null;
  est_disbursement_date: string | null;
  est_disbursement_amount: number | null;
  paid_date: string | null;
  paid_amount: number | null;
  bast_file: string | null;
  gr_file: string | null;
  invoice_file: string | null;
}

export interface InvoiceTrackerUpdate extends Audit {
  invoice_id: string | null;
  update_date: string;
  kind: "weekly" | "invoice_change" | "file_drop";
  payment_status: string | null;
  est_disbursement_date: string | null;
  est_disbursement_amount: number | null;
  note: string | null;
  file_path: string | null;
}

export interface AmsPosition extends Audit {
  project_id: string | null;
  position_title: string;
  qty_requested: number;
  qty_cancelled: number;
  request_date: string;
  needed_by_date: string;
  status: "open" | "closed" | "cancelled";
  ams_job_ref: string | null;
}

export type CandidateStage =
  | "hr_shortlist"
  | "scheduling"
  | "interview"
  | "offer"
  | "join"
  | "injected"
  | "dropped";

export interface AmsCandidate extends Audit {
  project_id: string | null;
  position_id: string | null;
  candidate_name: string;
  source: "ams" | "external";
  external_channel: "linkedin" | "job_post" | "referral" | "lainnya" | null;
  stage: CandidateStage;
  stage_changed_at: string;
  join_date: string | null;
  injected_to_ams: boolean;
  injected_at: string | null;
  ams_candidate_ref: string | null;
  drop_reason: string | null;
}

export type Rag = "green" | "amber" | "red";

export interface ClientProjectKpi extends Audit {
  project_id: string | null;
  name: string;
  period: string;
  target_value: number | null;
  actual_value: number | null;
  unit: string | null;
  higher_is_better: boolean;
  rag: Rag | null;
}

export interface ControlTowerItem extends Audit {
  meeting_date: string;
  rag: Rag;
  issue: string | null;
  action_plan: string | null;
  pic: string | null;
}

export interface MbrReport extends Audit {
  period_month: string;
  mbr_type: MbrType;
  due_date: string;
  sent_date: string | null;
  method: "online" | "offline";
  status: "draft" | "siap_kirim" | "terkirim";
  summary: string | null;
  kendala: string | null;
  action_plan: string | null;
  file_path: string | null;
}

export interface CostItem {
  label: string;
  amount: number;
}

export interface FirstClosing extends Audit {
  period_month: string;
  gross_revenue: number | null;
  gross_margin: number | null;
  cost_breakdown: CostItem[];
  annual_forecast: number | null;
  explain_revenue: string | null;
  explain_margin: string | null;
  explain_gpm: string | null;
  status: "draft" | "submitted";
}

export interface ClientSurvey extends Audit {
  survey_type: "csat" | "pulse";
  period: string;
  respondent_name: string | null;
  respondent_role: string | null;
  link_sent_date: string | null;
  reminder_1_date: string | null;
  reminder_2_date: string | null;
  reminder_3_date: string | null;
  reminder_count: number;
  status: "belum_isi" | "sudah_isi";
  filled_date: string | null;
  score: number | null;
}

export interface PksRecord extends Audit {
  project_id: string | null;
  pks_type: "baru" | "perpanjangan";
  pks_number: string | null;
  status: string;
  ball_holder: "bd" | "legal" | "klien" | "pmo" | "bm" | null;
  start_date: string | null;
  end_date: string | null;
  extend_decision: "belum" | "ya" | "tidak";
  addendum_changes: string | null;
  slack_link: string | null;
  history: string | null;
  file_path: string | null;
}

export interface WorkerContract extends Audit {
  project_id: string | null;
  worker_name: string;
  worker_ref: string | null;
  contract_kind: "new_joiner" | "perpanjangan";
  contract_type: "PKWT" | "PKWTT" | "Harian" | "Kemitraan" | "Lainnya";
  sign_status: "belum" | "di_privy" | "sudah";
  obstacle: "di_privy" | "isi_kontrak" | "lainnya" | null;
  obstacle_note: string | null;
  work_status: "belum_mulai" | "bekerja" | "selesai";
  start_date: string | null;
  end_date: string | null;
  file_path: string | null;
}

export interface ProjectDocument extends Audit {
  project_id: string;
  doc_type: "pod" | "pca";
  file_path: string | null;
  version: string | null;
  checklist: Record<string, boolean>;
  needs_update: boolean;
  assessed_date: string | null;
  complexity_level: "low" | "medium" | "high" | null;
  next_due_date: string | null;
}

export interface V2Data {
  invoices: Invoice[];
  invoiceUpdates: InvoiceTrackerUpdate[];
  positions: AmsPosition[];
  candidates: AmsCandidate[];
  projectKpis: ClientProjectKpi[];
  controlTower: ControlTowerItem[];
  mbrReports: MbrReport[];
  firstClosings: FirstClosing[];
  surveys: ClientSurvey[];
  pks: PksRecord[];
  contracts: WorkerContract[];
  documents: ProjectDocument[];
}

export const EMPTY_V2: V2Data = {
  invoices: [], invoiceUpdates: [], positions: [], candidates: [], projectKpis: [], controlTower: [],
  mbrReports: [], firstClosings: [], surveys: [], pks: [], contracts: [], documents: [],
};

/** Tabel V2 → kunci di V2Data, plus kolom numeric yang harus dijadikan number. */
const V2_TABLES: { table: string; key: keyof V2Data; numeric: string[]; order?: string }[] = [
  { table: "invoices", key: "invoices", order: "invoice_period",
    numeric: ["amount", "est_disbursement_amount", "paid_amount"] },
  { table: "invoice_tracker_updates", key: "invoiceUpdates", order: "update_date", numeric: ["est_disbursement_amount"] },
  { table: "ams_positions", key: "positions", order: "needed_by_date", numeric: ["qty_requested", "qty_cancelled"] },
  { table: "ams_candidates", key: "candidates", order: "stage_changed_at", numeric: [] },
  { table: "client_project_kpis", key: "projectKpis", order: "period", numeric: ["target_value", "actual_value"] },
  { table: "control_tower_items", key: "controlTower", order: "meeting_date", numeric: [] },
  { table: "mbr_reports", key: "mbrReports", order: "period_month", numeric: [] },
  { table: "first_closings", key: "firstClosings", order: "period_month",
    numeric: ["gross_revenue", "gross_margin", "annual_forecast"] },
  { table: "client_surveys", key: "surveys", order: "period", numeric: ["score", "reminder_count"] },
  { table: "pks_records", key: "pks", order: "updated_at", numeric: [] },
  { table: "worker_contracts", key: "contracts", order: "worker_name", numeric: [] },
  { table: "project_documents", key: "documents", order: "updated_at", numeric: [] },
];

export interface AppData {
  me: AppUser;
  /** BM/Admin: semua user. PMO: hanya dirinya sendiri (RLS). */
  users: AppUser[];
  /**
   * Klien yang boleh dilihat di semua halaman: BM/Admin semua klien,
   * PMO klien main + secondary (backup). Dipakai Dashboard, Invoice,
   * Fulfillment, MBR, First Closing, Survey/PKS/Dokumen.
   */
  clients: Client[];
  /** Semua klien (RLS: terbaca semua user aktif). Hanya untuk Control Tower. */
  allClients: Client[];
  assignments: ClientAssignment[];
  projects: Project[];
  entries: ProgressEntry[];
  v2: V2Data;
  /** Tabel V2 yang belum ada di database (schema_v2.sql belum dijalankan). */
  missingTables: string[];
}

const toNum = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));

function isMissingTable(err: { code?: string; message?: string }) {
  return (
    err.code === "42P01" ||
    err.code === "PGRST205" ||
    /does not exist|could not find the table/i.test(err.message ?? "")
  );
}

/**
 * Memuat semua data yang boleh dilihat user login.
 * Mengembalikan null jika akun login belum terdaftar/aktif di tabel users.
 */
export async function loadAppData(authUserId: string): Promise<AppData | null> {
  const sb = getSupabase();

  const meRes = await sb.from("users").select("*").eq("auth_user_id", authUserId).maybeSingle();
  if (meRes.error) throw new Error(meRes.error.message);
  if (!meRes.data) return null;

  const [users, clients, assignments, projects, entries] = await Promise.all([
    sb.from("users").select("*").order("name"),
    sb.from("clients").select("*").order("name"),
    sb.from("client_assignments").select("*"),
    sb.from("projects").select("*").order("start_date", { ascending: false }),
    sb
      .from("progress_entries")
      .select("*")
      .order("event_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(5000),
  ]);

  for (const res of [users, clients, assignments, projects, entries]) {
    if (res.error) throw new Error(res.error.message);
  }

  const v2: V2Data = { ...EMPTY_V2 };
  const missingTables: string[] = [];
  const v2Results = await Promise.all(
    V2_TABLES.map((t) => {
      let q = sb.from(t.table).select("*");
      if (t.order) q = q.order(t.order, { ascending: false });
      return q.limit(5000);
    }),
  );
  V2_TABLES.forEach((t, i) => {
    const res = v2Results[i];
    if (res.error) {
      if (isMissingTable(res.error)) {
        missingTables.push(t.table);
        return;
      }
      throw new Error(`${t.table}: ${res.error.message}`);
    }
    const rows = (res.data ?? []).map((r: Record<string, unknown>) => {
      const out = { ...r };
      for (const col of t.numeric) out[col] = toNum(r[col]);
      return out;
    });
    (v2[t.key] as unknown[]) = rows;
  });

  const me = meRes.data as AppUser;
  const allClients = (clients.data ?? []) as Client[];
  const assignmentRows = (assignments.data ?? []) as ClientAssignment[];
  // PMO: hanya klien dengan assignment aktif (main/secondary). RLS juga
  // memblok data klien lain; filter ini menjaga daftar klien tetap rapi
  // karena tabel clients sendiri terbaca semua user (Control Tower).
  const visible = isManager(me)
    ? allClients
    : allClients.filter((c) => assignedRole({ me, assignments: assignmentRows }, c.id) !== null);

  return {
    me,
    users: (users.data ?? []) as AppUser[],
    clients: visible,
    allClients,
    assignments: assignmentRows,
    projects: (projects.data ?? []) as Project[],
    entries: ((entries.data ?? []) as ProgressEntry[]).map((e) => ({
      ...e,
      // kolom numeric bisa datang sebagai string dari PostgREST
      value_numeric: e.value_numeric === null ? null : Number(e.value_numeric),
    })),
    v2,
    missingTables,
  };
}

// ---------------------------------------------------------------------
// Hak akses per klien (cermin RLS di supabase/schema_v3_access.sql).
// Frontend memakai ini untuk menampilkan/menyembunyikan tombol; database
// tetap menolak tulisan yang tidak berhak.
// ---------------------------------------------------------------------

type AccessSource = Pick<AppData, "me" | "assignments">;

/** Peran user login di sebuah klien hari ini (WIB): main, secondary, atau null. */
export function assignedRole(data: AccessSource, clientId: string, today = todayWIB()): AssignmentRole | null {
  let role: AssignmentRole | null = null;
  for (const a of data.assignments) {
    if (a.user_id !== data.me.id || a.client_id !== clientId) continue;
    if (a.start_date > today || (a.end_date && a.end_date < today)) continue;
    if ((a.role_assignment ?? "main") === "main") return "main";
    role = "secondary";
  }
  return role;
}

/** BM/Admin: semua klien. PMO: hanya klien di mana dia main PMO. */
export function canEditClient(data: AccessSource, clientId: string | null | undefined, today = todayWIB()): boolean {
  if (isManager(data.me)) return true;
  if (!clientId) return false;
  return assignedRole(data, clientId, today) === "main";
}

/** TRUE jika user login adalah PMO backup (secondary) klien ini: read-only. */
export function isBackupClient(data: AccessSource, clientId: string, today = todayWIB()): boolean {
  return !isManager(data.me) && assignedRole(data, clientId, today) === "secondary";
}

/** Klien aktif yang boleh DILIHAT: BM semua, PMO main + secondary. */
export function myClients(data: AppData, today: string): Client[] {
  const active = data.clients.filter((c) => c.status === "active");
  if (isManager(data.me)) return active;
  return active.filter((c) => assignedRole(data, c.id, today) !== null);
}

/** Klien aktif yang boleh DIEDIT (pilihan di form tambah data): BM semua, PMO hanya main. */
export function editableClients(data: AppData, today: string): Client[] {
  return myClients(data, today).filter((c) => canEditClient(data, c.id, today));
}

// ---------------------------------------------------------------------
// File (Supabase Storage, bucket privat "pmo-files")
// Path wajib "<client_id>/<folder>/<nama file>" — dicek RLS storage.
// ---------------------------------------------------------------------

export const FILE_BUCKET = "pmo-files";

export async function uploadFile(clientId: string, folder: string, file: File): Promise<string> {
  const safe = file.name.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(-80);
  const path = `${clientId}/${folder}/${Date.now()}-${safe}`;
  const { error } = await getSupabase().storage.from(FILE_BUCKET).upload(path, file, { upsert: false });
  if (error) throw new Error(`Upload gagal: ${error.message}`);
  return path;
}

export async function openFile(path: string) {
  const { data, error } = await getSupabase().storage.from(FILE_BUCKET).createSignedUrl(path, 300);
  if (error || !data) throw new Error(error?.message ?? "Gagal membuka file");
  window.open(data.signedUrl, "_blank", "noopener");
}
