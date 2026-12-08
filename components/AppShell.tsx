"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import type { Session } from "@supabase/supabase-js";
import { ROLE_LABEL, getSupabase, loadAppData, supabaseConfigured, type AppData } from "@/lib/supabase";

export const NAV: { href: string; label: string }[] = [
  { href: "/", label: "Dashboard KPI" },
  { href: "/control-tower", label: "Control Tower" },
  { href: "/invoice-tracker", label: "Invoice Tracker" },
  { href: "/fulfillment", label: "Fulfillment AMS" },
  { href: "/pmo-kpi", label: "CSAT · PKS · Kontrak · POD/PCA" },
  { href: "/mbr", label: "MBR" },
  { href: "/first-closing", label: "First Closing" },
];

/**
 * Kerangka semua halaman: cek login, muat data (RLS), header + navigasi.
 * Halaman menerima data lewat render prop supaya bisa memanggil reload() setelah simpan.
 */
export default function AppShell({
  children,
  bare = false,
}: {
  children: (data: AppData, reload: () => Promise<void>) => ReactNode;
  /** Tanpa header/navigasi (dipakai mode presentasi). */
  bare?: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [session, setSession] = useState<Session | null>(null);
  const [data, setData] = useState<AppData | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "unregistered" | "error">("loading");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!supabaseConfigured) return;
    const sb = getSupabase();
    sb.auth.getSession().then(({ data }) => {
      if (!data.session) router.replace("/login");
      else setSession(data.session);
    });
    const { data: sub } = sb.auth.onAuthStateChange((_event, s) => {
      if (!s) router.replace("/login");
      else setSession(s);
    });
    return () => sub.subscription.unsubscribe();
  }, [router]);

  const authUserId = session?.user.id;

  const reload = useCallback(async () => {
    if (!authUserId) return;
    try {
      const result = await loadAppData(authUserId);
      if (!result) {
        setState("unregistered");
        return;
      }
      setData(result);
      setState("ready");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setState("error");
    }
  }, [authUserId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  async function logout() {
    await getSupabase().auth.signOut();
    router.replace("/login");
  }

  if (!supabaseConfigured) {
    return (
      <main className="container">
        <div className="card">
          <h1>KPI Tracker</h1>
          <p className="error">
            SUPABASE_URL dan SUPABASE_ANON_KEY belum diisi. Isi di Vercel &gt; Settings &gt; Environment
            Variables, lalu redeploy.
          </p>
        </div>
      </main>
    );
  }

  if (state === "loading") {
    return (
      <main className="container">
        <p className="muted">Memuat…</p>
      </main>
    );
  }

  if (state === "unregistered" || state === "error" || !data) {
    return (
      <main className="container">
        <div className="card">
          <h1>KPI Tracker</h1>
          {state === "unregistered" ? (
            <p>
              Login berhasil sebagai <strong>{session?.user.email}</strong>, tapi akun ini belum tertaut ke data di
              tabel <code>users</code> (email belum ada, berbeda, atau tidak aktif). Minta Business Manager (BM)
              menambahkan email Anda.
            </p>
          ) : (
            <p className="error">Gagal memuat data: {error}</p>
          )}
          <button onClick={logout}>Keluar</button>
        </div>
      </main>
    );
  }

  if (bare) return <>{children(data, reload)}</>;

  return (
    <main className="container">
      <header className="header">
        <div>
          <h1>KPI Tracker · PMO</h1>
          <p className="muted small">
            {data.me.name} · {ROLE_LABEL[data.me.role] ?? data.me.role}
          </p>
        </div>
        <button className="secondary" onClick={logout}>
          Keluar
        </button>
      </header>

      <nav className="tabs nav">
        {NAV.map((n) => (
          <Link key={n.href} href={n.href} className={pathname === n.href ? "active" : ""}>
            {n.label}
          </Link>
        ))}
      </nav>

      {data.missingTables.length > 0 && (
        <div className="banner banner-warning" style={{ marginBottom: 16 }}>
          Tabel V2 belum ada di database ({data.missingTables.join(", ")}). Jalankan{" "}
          <code>supabase/schema_v2.sql</code> di Supabase SQL Editor.
        </div>
      )}

      {children(data, reload)}
    </main>
  );
}
