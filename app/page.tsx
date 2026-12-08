"use client";

import { useState } from "react";
import AppShell from "@/components/AppShell";
import ClientList from "@/components/ClientList";
import Dashboard from "@/components/Dashboard";
import ProgressForm from "@/components/ProgressForm";

type Tab = "dashboard" | "clients" | "add";

export default function HomePage() {
  const [tab, setTab] = useState<Tab>("dashboard");
  return (
    <AppShell>
      {(data, reload) => (
        <>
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
          {tab === "clients" && <ClientList data={data} onChanged={reload} />}
          {tab === "add" && <ProgressForm data={data} onSaved={reload} />}
        </>
      )}
    </AppShell>
  );
}
