"use client";

import type { AppData } from "@/lib/supabase";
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

export default function ClientList({ data }: { data: AppData }) {
  const today = todayWIB();
  const month = monthOf(today);
  const input = { month, today, clients: data.clients, projects: data.projects, entries: data.entries };
  const isAdmin = data.me.role === "admin";

  const csat = new Map(csatByClient(input).map((r) => [r.client.id, r]));
  const missingPulse = new Set(clientsWithoutPulse(input).map((c) => c.id));
  const pulseLate = dayOf(today) >= 20;
  const userName = new Map(data.users.map((u) => [u.id, u.name]));

  const picsOf = (clientId: string) =>
    data.assignments
      .filter(
        (a) => a.client_id === clientId && a.start_date <= today && (!a.end_date || a.end_date >= today),
      )
      .map((a) => userName.get(a.user_id))
      .filter((n): n is string => Boolean(n));

  return (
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
                </tr>
              );
            })}
            {data.clients.length === 0 && (
              <tr>
                <td colSpan={isAdmin ? 7 : 6} className="muted">
                  {isAdmin ? "Belum ada klien." : "Belum ada klien yang di-assign ke Anda."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="muted small">Arti warna CSAT: {STATUS_LABEL.on_track} ≥ 8,0 · {STATUS_LABEL.off_track} &lt; 8,0</p>
    </section>
  );
}
