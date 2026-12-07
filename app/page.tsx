"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { Session } from "@supabase/supabase-js";
import ClientList from "@/components/ClientList";
import Dashboard from "@/components/Dashboard";
import ProgressForm from "@/components/ProgressForm";
import { ROLE_LABEL, getSupabase, loadAppData, supabaseConfigured, type AppData } from "@/lib/supabase";

type Tab = "dashboard" | "clients" | "add";

export default function HomePage() {
  const router = useRouter();
  const [session, setSession] = useState<Session | null>(null);
  const [data, setData] = useState<AppData | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "unregistered" | "error">("loading");
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("dashboard");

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

  return (
    <main className="container">
      <header className="header">
        <div>
          <h1>KPI Tracker</h1>
          <p className="muted small">
            {data.me.name} · {ROLE_LABEL[data.me.role]}
          </p>
        </div>
        <button className="secondary" onClick={logout}>
          Keluar
        </button>
      </header>

      <nav className="tabs">
        <button className={tab === "dashboard" ? "active" : ""} onClick={() => setTab("dashboard")}>
          Dashboard
        </button>
        <button className={tab === "clients" ? "active" : ""} onClick={() => setTab("clients")}>
          Klien
        </button>
        <button className={tab === "add" ? "active" : ""} onClick={() => setTab("add")}>
          + Tambah Progres
        </button>
      </nav>

      {tab === "dashboard" && <Dashboard data={data} onChanged={reload} />}
      {tab === "clients" && <ClientList data={data} />}
      {tab === "add" && <ProgressForm data={data} onSaved={reload} />}
    </main>
  );
}
