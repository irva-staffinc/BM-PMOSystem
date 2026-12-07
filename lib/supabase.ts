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

/** Role di database: "admin" = Business Manager (BM), "member" = PMO. */
export type Role = "admin" | "member";

export const ROLE_LABEL: Record<Role, string> = {
  admin: "Business Manager (BM)",
  member: "PMO",
};

export interface AppUser {
  id: string;
  auth_user_id: string | null;
  name: string;
  email: string;
  role: Role;
  active: boolean;
}

export interface Client {
  id: string;
  name: string;
  industry: string | null;
  status: "active" | "inactive";
}

export interface ClientAssignment {
  id: string;
  client_id: string;
  user_id: string;
  start_date: string;
  end_date: string | null;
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

export interface AppData {
  me: AppUser;
  /** BM: semua user. PMO: hanya dirinya sendiri (RLS). */
  users: AppUser[];
  clients: Client[];
  assignments: ClientAssignment[];
  projects: Project[];
  entries: ProgressEntry[];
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

  return {
    me: meRes.data as AppUser,
    users: (users.data ?? []) as AppUser[],
    clients: (clients.data ?? []) as Client[],
    assignments: (assignments.data ?? []) as ClientAssignment[],
    projects: (projects.data ?? []) as Project[],
    entries: ((entries.data ?? []) as ProgressEntry[]).map((e) => ({
      ...e,
      // kolom numeric bisa datang sebagai string dari PostgREST
      value_numeric: e.value_numeric === null ? null : Number(e.value_numeric),
    })),
  };
}
