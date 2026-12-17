"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import type { Session } from "@supabase/supabase-js";
import { ROLE_LABEL, getSupabase, isManager, loadAppData, supabaseConfigured, type AppData } from "@/lib/supabase";
import { formatDate, todayWIB } from "@/lib/dates";
import { weekCycle } from "@/lib/v2";
import {
  IconClipboard, IconFile, IconGauge, IconLogout, IconMenu, IconReceipt, IconTower, IconUsers, IconWallet, IconX,
} from "@/components/icons";

/** managerOnly: hanya tampil untuk BM/Admin (mis. Setting Target KPI, Assignment Klien, Audit Log, Manajemen User). */
type NavItem = { href: string; label: string; icon: ReactNode; managerOnly?: boolean };

/** Navigasi dikelompokkan mengikuti ritme kerja: mingguan (Jumat → Senin), KPI, bulanan. */
export const NAV: { group: string; items: NavItem[] }[] = [
  { group: "Ringkasan", items: [{ href: "/", label: "Dashboard KPI", icon: <IconGauge /> }] },
  {
    group: "Mingguan",
    items: [
      { href: "/control-tower", label: "Control Tower", icon: <IconTower /> },
      { href: "/invoice-tracker", label: "Invoice Tracker", icon: <IconReceipt /> },
      { href: "/fulfillment", label: "Fulfillment AMS", icon: <IconUsers /> },
    ],
  },
  { group: "KPI PMO", items: [{ href: "/pmo-kpi", label: "Survey, PKS & Dokumen", icon: <IconClipboard /> }] },
  {
    group: "Bulanan",
    items: [
      { href: "/mbr", label: "MBR", icon: <IconFile /> },
      { href: "/first-closing", label: "First Closing", icon: <IconWallet /> },
    ],
  },
];

/**
 * Kerangka semua halaman: cek login, muat data (RLS), header + navigasi.
 * Halaman menerima data lewat render prop supaya bisa memanggil reload() setelah simpan.
 */
export default function AppShell({
  children,
  bare = false,
  managerOnly = false,
}: {
  children: (data: AppData, reload: () => Promise<void>) => ReactNode;
  /** Tanpa header/navigasi (dipakai mode presentasi). */
  bare?: boolean;
  /**
   * Halaman khusus BM/Admin. PMO melihat pesan "akses ditolak" dan halaman
   * tidak dirender. Database tetap menolak lewat RLS (users,
   * client_assignments, pengaturan klien hanya bisa ditulis BM/Admin).
   */
  managerOnly?: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [session, setSession] = useState<Session | null>(null);
  const [data, setData] = useState<AppData | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "unregistered" | "error">("loading");
  const [error, setError] = useState<string | null>(null);
  /** Navigasi sebagai panel geser di tablet potret & HP (≤ 1024px). */
  const [navOpen, setNavOpen] = useState(false);
  const mainRef = useRef<HTMLElement>(null);

  // Tutup panel navigasi saat pindah halaman atau menekan Escape; kunci scroll halaman saat terbuka.
  useEffect(() => setNavOpen(false), [pathname]);
  useEffect(() => {
    if (!navOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setNavOpen(false);
    document.addEventListener("keydown", onKey);
    document.body.classList.add("no-scroll");
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.classList.remove("no-scroll");
    };
  }, [navOpen]);

  // Label kolom untuk tampilan tabel-jadi-kartu di HP: setiap <td> diberi
  // data-label dari judul kolom <th>. Berlaku untuk semua tabel tanpa perlu
  // mengubah tiap halaman; diperbarui saat isi tabel berubah.
  useEffect(() => {
    const root = mainRef.current;
    if (!root) return;
    let frame = 0;
    const label = () => {
      frame = 0;
      root.querySelectorAll("table").forEach((table) => {
        const heads = Array.from(table.querySelectorAll("thead th")).map((th) => th.textContent?.trim() ?? "");
        table.querySelectorAll("tbody tr").forEach((tr) => {
          let col = 0;
          for (const cell of Array.from(tr.children) as HTMLTableCellElement[]) {
            const text = cell.colSpan > 1 ? "" : heads[col] ?? "";
            if (cell.dataset.label !== text) cell.dataset.label = text;
            col += cell.colSpan || 1;
          }
        });
      });
    };
    label();
    const observer = new MutationObserver(() => {
      if (!frame) frame = requestAnimationFrame(label);
    });
    observer.observe(root, { childList: true, subtree: true, characterData: true });
    return () => {
      observer.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [state]);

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
      <main className="container loading-screen" aria-busy="true">
        <p className="muted">Memuat data…</p>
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

  const manager = isManager(data.me);
  const denied = managerOnly && !manager;
  // Kolom role_assignment belum ada = schema_v3_access.sql belum dijalankan.
  const accessMigrationMissing = data.assignments.length > 0 && !("role_assignment" in data.assignments[0]);

  if (bare) return <>{denied ? null : children(data, reload)}</>;

  const cycle = weekCycle(todayWIB());
  const currentLabel =
    NAV.flatMap((g) => g.items).find((n) => n.href === pathname)?.label ?? "KPI Tracker";

  return (
    <div className={`shell${navOpen ? " nav-open" : ""}`}>
      <header className="topbar">
        <button
          className="ghost icon-btn menu-btn"
          aria-label="Buka menu"
          aria-expanded={navOpen}
          aria-controls="app-sidebar"
          onClick={() => setNavOpen(true)}
        >
          <IconMenu size={20} />
        </button>
        <span className="brand-mark" aria-hidden="true">K</span>
        <strong className="topbar-title">{currentLabel}</strong>
        <span className="topbar-cycle" title="Weekly Meeting Senin">
          Senin {formatDate(cycle.meeting)}
        </span>
      </header>
      <div className="scrim" aria-hidden="true" onClick={() => setNavOpen(false)} />

      <aside id="app-sidebar" className="sidebar" aria-label="Menu">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">K</span>
          <div>
            <strong>KPI Tracker</strong>
            <span>Business Manager &amp; PMO</span>
          </div>
          <button className="ghost icon-btn nav-close" aria-label="Tutup menu" onClick={() => setNavOpen(false)}>
            <IconX size={18} />
          </button>
        </div>

        <div className="cycle" title="Siklus mingguan: PMO update Jumat, presentasi Senin">
          <span>Update Jumat</span>
          <strong>{formatDate(cycle.friday)}</strong>
          <span>Meeting Senin</span>
          <strong>{formatDate(cycle.meeting)}</strong>
        </div>

        <nav className="side-nav" aria-label="Navigasi utama">
          {NAV.map((g) => (
            <div key={g.group} className="side-group">
              <span className="side-group-label">{g.group}</span>
              {g.items.filter((n) => manager || !n.managerOnly).map((n) => (
                <Link
                  key={n.href}
                  href={n.href}
                  className={pathname === n.href ? "active" : ""}
                  aria-current={pathname === n.href ? "page" : undefined}
                >
                  {n.icon}
                  <span>{n.label}</span>
                </Link>
              ))}
            </div>
          ))}
        </nav>

        <div className="side-user">
          <div>
            <strong>{data.me.name}</strong>
            <span>{ROLE_LABEL[data.me.role] ?? data.me.role}</span>
          </div>
          <button className="ghost icon-btn" onClick={logout} aria-label="Keluar" title="Keluar">
            <IconLogout />
          </button>
        </div>
      </aside>

      <main className="content" ref={mainRef}>
        {data.missingTables.length > 0 && (
          <div className="banner banner-warning" style={{ marginBottom: 20 }}>
            Tabel V2 belum ada di database ({data.missingTables.join(", ")}). Jalankan{" "}
            <code>supabase/schema_v2.sql</code> di Supabase SQL Editor.
          </div>
        )}
        {manager && accessMigrationMissing && (
          <div className="banner banner-warning" style={{ marginBottom: 20 }}>
            Aturan akses PMO main/backup belum aktif di database. Jalankan{" "}
            <code>supabase/schema_v3_access.sql</code> di Supabase SQL Editor.
          </div>
        )}
        {denied ? (
          <section className="card">
            <h2>Akses ditolak</h2>
            <p className="muted">Halaman ini khusus Business Manager (BM) / Admin.</p>
            <Link href="/">Kembali ke Dashboard</Link>
          </section>
        ) : (
          children(data, reload)
        )}
      </main>
    </div>
  );
}
