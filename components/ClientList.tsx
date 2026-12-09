"use client";

import { useState } from "react";
import { assignedRole, isManager, type AppData, type Client } from "@/lib/supabase";
import { RecordForm, type Field } from "@/components/ui";
import {
  STATUS_LABEL,
  clientsWithoutPulse,
  csatByClient,
  dayOf,
  formatMonth,
  monthOf,
  quarterPeriod,
  todayWIB,
} from "@/lib/kpi";

const SETTINGS_FIELDS: Field[] = [
  { key: "requires_bast_gr", label: "Klien tricky: invoice perlu BAST/GR (mis. Danone)", type: "bool" },
  { key: "bast_gr_warning_days", label: "Warning jika menunggu BAST/GR lebih dari (hari)", type: "number", required: true },
  { key: "invoice_max_send_days", label: "Batas kirim invoice setelah tanggal gajian (hari)", type: "number", required: true },
  { key: "mbr_types", label: "Jenis MBR", type: "checklist", options: [
    { value: "reguler", label: "Reguler (tgl 8)" }, { value: "ps", label: "PS (tgl 5)" }, { value: "proman", label: "Proman (tgl 8)" },
  ] },
  { key: "mbr_offline", label: "MBR dipresentasikan offline", type: "bool" },
];

export default function ClientList({ data, onChanged }: { data: AppData; onChanged: () => Promise<void> }) {
  const [editing, setEditing] = useState<Client | null>(null);
  const today = todayWIB();
  const month = monthOf(today);
  const input = { month, today, clients: data.clients, projects: data.projects, entries: data.entries, v2: data.v2 };
  const isAdmin = isManager(data.me);
  const v2Ready = !data.missingTables.length;

  const csat = new Map(csatByClient(input).map((r) => [r.client.id, r]));
  const missingPulse = new Set(clientsWithoutPulse(input).map((c) => c.id));
  const pulseLate = dayOf(today) >= 20;
  const userName = new Map(data.users.map((u) => [u.id, u.name]));

  const picsOf = (clientId: string) =>
    data.assignments
      .filter(
        (a) => a.client_id === clientId && a.start_date <= today && (!a.end_date || a.end_date >= today),
      )
      .map((a) => {
        const n = userName.get(a.user_id);
        return n && (a.role_assignment ?? "main") === "secondary" ? `${n} (backup)` : n;
      })
      .filter((n): n is string => Boolean(n));

  return (
    <div className="stack plain-stack">
    {editing && (
      <RecordForm
        key={editing.id}
        table="clients"
        title={`pengaturan V2 — ${editing.name}`}
        fields={SETTINGS_FIELDS}
        initial={{
          id: editing.id,
          requires_bast_gr: editing.requires_bast_gr ?? false,
          bast_gr_warning_days: editing.bast_gr_warning_days ?? 14,
          invoice_max_send_days: editing.invoice_max_send_days ?? 3,
          mbr_types: Object.fromEntries((editing.mbr_types ?? ["reguler"]).map((t) => [t, true])),
          mbr_offline: editing.mbr_offline ?? false,
        }}
        clients={data.clients}
        projects={[]}
        validate={(v) => (Object.values(v.mbr_types as Record<string, boolean>).some(Boolean) ? null : "Pilih minimal satu jenis MBR.")}
        transform={(v) => ({
          ...v,
          mbr_types: Object.entries(v.mbr_types as Record<string, boolean>).filter(([, on]) => on).map(([k]) => k),
        })}
        onCancel={() => setEditing(null)}
        onSaved={async () => {
          setEditing(null);
          await onChanged();
        }}
      />
    )}
    <section className="card">
      <h2>{isAdmin ? "Semua klien" : "Klien saya"}</h2>
      <p className="muted small">
        CSAT: {quarterPeriod(month, today).label} · Pulse check: {formatMonth(month)}
      </p>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Klien</th>
              <th>Industri</th>
              <th>Status</th>
              <th>Project ongoing</th>
              <th>CSAT</th>
              <th>Pulse check</th>
              {isAdmin && <th>PMO (PIC)</th>}
              <th>Invoice / MBR</th>
            </tr>
          </thead>
          <tbody>
            {data.clients.map((c) => {
              const projects = data.projects.filter((p) => p.client_id === c.id);
              const ongoing = projects.filter((p) => p.status === "ongoing");
              const row = csat.get(c.id);
              const active = c.status === "active";
              const missing = missingPulse.has(c.id);
              return (
                <tr key={c.id}>
                  <td>
                    <strong>{c.name}</strong>
                    {!isAdmin &&
                      (assignedRole(data, c.id, today) === "secondary" ? (
                        <span className="pill tone-amber backup-tag">Backup · read-only</span>
                      ) : (
                        <span className="pill tone-blue backup-tag">Main</span>
                      ))}
                    {ongoing.length > 0 && (
                      <div className="muted small">{ongoing.map((p) => p.name).join(" · ")}</div>
                    )}
                  </td>
                  <td>{c.industry ?? "—"}</td>
                  <td>{active ? "Aktif" : "Nonaktif"}</td>
                  <td>
                    {ongoing.length}/{projects.length}
                  </td>
                  <td>
                    {row ? (
                      <span className={`pill pill-${row.status}`}>
                        {row.average === null ? "Belum ada" : row.average.toFixed(2).replace(".", ",")}
                      </span>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td>
                    {!active ? (
                      "—"
                    ) : missing ? (
                      <span className={`pill ${pulseLate ? "pill-at_risk" : "pill-na"}`}>
                        {pulseLate ? "Belum submit (flag)" : "Belum submit"}
                      </span>
                    ) : (
                      <span className="pill pill-on_track">Sudah submit</span>
                    )}
                  </td>
                  {isAdmin && <td>{picsOf(c.id).join(", ") || "—"}</td>}
                  <td className="small">
                    {c.requires_bast_gr ? `Wajib BAST/GR (warning > ${c.bast_gr_warning_days ?? 14} hr)` : "Reguler"}
                    <div className="muted">
                      Kirim ≤ H+{c.invoice_max_send_days ?? 3} · MBR {(c.mbr_types ?? ["reguler"]).join(" + ")}
                      {c.mbr_offline ? " (offline)" : ""}
                    </div>
                    {isAdmin && v2Ready && (
                      <button className="secondary small-btn" onClick={() => setEditing(c)}>
                        Atur
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
            {data.clients.length === 0 && (
              <tr>
                <td colSpan={isAdmin ? 8 : 7} className="muted">
                  {isAdmin ? "Belum ada klien." : "Belum ada klien yang di-assign ke Anda."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="muted small">Arti warna CSAT: {STATUS_LABEL.on_track} ≥ 8,0 · {STATUS_LABEL.off_track} &lt; 8,0</p>
    </section>
    </div>
  );
}
