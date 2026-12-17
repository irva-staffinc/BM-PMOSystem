"use client";

import { IconAlert, IconArrowLeft, IconArrowRight, IconCheck, IconFlag, IconPlay, IconX } from "@/components/icons";
import { useCallback, useEffect, useState } from "react";
import AppShell from "@/components/AppShell";
import { ClientFilter, Pill } from "@/components/ui";
import { STATUS_LABEL, computeKpis, type KpiResult } from "@/lib/kpi";
import { addDays, formatDate, monthOf, todayWIB } from "@/lib/dates";
import { assignedRole, canEditClient, getSupabase, isManager, type AppData, type Client, type Rag } from "@/lib/supabase";
import {
  RAG_LABEL,
  clientFlags,
  fridayChecklist,
  pmoUpdateStatus,
  projectKpiRag,
  suggestedRag,
  weekCycle,
  type ClientFlag,
  type FridayChecklist,
} from "@/lib/v2";

const RAG_TONE: Record<Rag, "green" | "amber" | "red"> = { green: "green", amber: "amber", red: "red" };
const STATUS_TONE = { on_track: "green", at_risk: "amber", off_track: "red", na: "grey" } as const;

export default function ControlTowerPage() {
  return <AppShell>{(data, reload) => <ControlTower data={data} reload={reload} />}</AppShell>;
}

interface CardModel {
  client: Client;
  /** Peran user login di klien ini. "view" = PMO lain, hanya lihat Control Tower. */
  access: "manager" | "main" | "secondary" | "view";
  canEdit: boolean;
  /** Checklist, red flag & KPI PMO hanya untuk BM dan PMO main/secondary (RLS). */
  detail: boolean;
  pics: string[];
  backups: string[];
  rag: Rag;
  ragSaved: boolean;
  checklist: FridayChecklist;
  flags: ClientFlag[];
  kpis: KpiResult[];
  projectKpis: AppData["v2"]["projectKpis"];
  item: AppData["v2"]["controlTower"][number] | undefined;
  lastWeek: AppData["v2"]["controlTower"][number] | undefined;
}

function buildCards(data: AppData, clients: Client[], today: string): CardModel[] {
  const cycle = weekCycle(today);
  const month = monthOf(today);
  const userName = new Map(data.users.map((u) => [u.id, u.name]));
  return clients.map((client) => {
    const role = assignedRole(data, client.id, today);
    const access: CardModel["access"] = isManager(data.me) ? "manager" : role ?? "view";
    const detail = access !== "view";
    const flags = detail ? clientFlags(data, client, today) : [];
    const item = data.v2.controlTower.find((i) => i.client_id === client.id && i.meeting_date === cycle.meeting);
    const lastWeek = data.v2.controlTower.find((i) => i.client_id === client.id && i.meeting_date === addDays(cycle.meeting, -7));
    const projectKpis = data.v2.projectKpis.filter((k) => k.client_id === client.id && k.period === month);
    const kpis = projectKpis.length || !detail
      ? []
      : computeKpis({
          month,
          today,
          clients: [client],
          projects: data.projects.filter((p) => p.client_id === client.id),
          entries: data.entries.filter((e) => e.client_id === client.id),
          v2: data.v2,
        });
    const active = data.assignments.filter(
      (a) => a.client_id === client.id && a.start_date <= today && (!a.end_date || a.end_date >= today),
    );
    const names = (main: boolean) =>
      active
        .filter((a) => ((a.role_assignment ?? "main") === "main") === main)
        .map((a) => userName.get(a.user_id))
        .filter((n): n is string => Boolean(n));
    return {
      client,
      access,
      canEdit: canEditClient(data, client.id, today),
      detail,
      pics: names(true),
      backups: names(false),
      rag: item?.rag ?? (detail ? suggestedRag(flags) : "green"),
      ragSaved: Boolean(item),
      checklist: fridayChecklist(data, client.id, today),
      flags,
      kpis,
      projectKpis,
      item,
      lastWeek,
    };
  });
}

function ControlTower({ data, reload }: { data: AppData; reload: () => Promise<void> }) {
  const today = todayWIB();
  const cycle = weekCycle(today);
  // Weekly Meeting Senin: semua PMO melihat SEMUA klien aktif (read-only);
  // tombol edit hanya muncul di klien miliknya (canEdit), dan RLS menolak
  // tulisan ke klien lain.
  const clients = data.allClients.filter((c) => c.status === "active");
  const [clientId, setClientId] = useState("");
  const [present, setPresent] = useState<number | null>(null);
  const manager = isManager(data.me);

  const shown = clients.filter((c) => !clientId || c.id === clientId);
  const cards = buildCards(data, shown, today);
  const notReady = cards.filter((c) => c.detail && !c.checklist.ready);
  const pmos = pmoUpdateStatus(data, today, clients);

  async function enterPresentation() {
    setPresent(0);
    try {
      await document.documentElement.requestFullscreen?.();
    } catch {
      /* fullscreen bisa ditolak browser; mode presentasi tetap jalan */
    }
  }

  const exitPresentation = useCallback(() => {
    setPresent(null);
    if (document.fullscreenElement) void document.exitFullscreen?.();
  }, []);

  if (manager && present !== null && cards.length > 0) {
    return (
      <Presentation
        cards={cards}
        index={Math.min(present, cards.length - 1)}
        meeting={cycle.meeting}
        onIndex={setPresent}
        onExit={exitPresentation}
      />
    );
  }

  return (
    <div className="stack">
      <section className="card">
        <div className="toolbar">
          <div>
            <h2>Weekly Control Tower</h2>
            <p>
              Periode minggu <strong>{formatDate(cycle.periodStart)} – {formatDate(cycle.friday)}</strong> · Weekly Meeting Senin{" "}
              <strong>{formatDate(cycle.meeting)}</strong>
            </p>
          </div>
          <div className="actions">
            <ClientFilter clients={clients} value={clientId} onChange={setClientId} />
            {manager && (
              <button onClick={enterPresentation} disabled={cards.length === 0}>
                <IconPlay size={14} /> Presentation mode
              </button>
            )}
          </div>
        </div>
        {pmos.length > 0 && (
          <div className="pmo-status">
            <span className="small muted">
              PMO sudah update: {pmos.filter((p) => p.updated).length}/{pmos.length}
            </span>
            {pmos.map((p) => (
              <Pill key={p.user.id} tone={p.updated ? "green" : "red"}>
                {p.user.name}: {p.updated ? "Sudah update" : `Belum (${p.notReady.length} klien)`}
              </Pill>
            ))}
          </div>
        )}
        {!manager && (
          <p className="muted small">
            Semua klien tampil read-only untuk Weekly Meeting Senin. Anda hanya bisa mengedit klien di mana Anda PMO main;
            checklist, red flag &amp; KPI PMO hanya terlihat untuk klien Anda (main/backup).
          </p>
        )}
      </section>

      {notReady.length > 0 ? (
        <div className="banner banner-danger">
          Belum Siap Presentasi Senin — {notReady.length} klien belum lengkap checklist Jumat:{" "}
          {notReady.map((c) => c.client.name).join(", ")}
        </div>
      ) : (
        cards.length > 0 && <div className="banner banner-neutral">Semua klien siap dipresentasikan Senin.</div>
      )}

      {cards.map((card) => (
        <ClientCard key={card.client.id} card={card} meeting={cycle.meeting} onSaved={reload} />
      ))}
      {cards.length === 0 && <p className="muted">Belum ada klien aktif.</p>}
    </div>
  );
}

function Checklist({ c }: { c: FridayChecklist }) {
  const item = (ok: boolean, label: string, extra?: string) => (
    <li className={ok ? "success" : "text-danger"}>
      {ok ? <IconCheck size={15} /> : <IconX size={15} />}
      <span>
        {label}
        {extra && <span className="muted small"> {extra}</span>}
      </span>
    </li>
  );
  return (
    <ul className="plain checklist-view">
      {item(c.invoice, "Invoice Tracker sudah update Jumat ini?", c.invoiceLast ? `(terakhir ${formatDate(c.invoiceLast)})` : "")}
      {item(c.fulfillment, "Fulfillment AMS sudah update?", c.fulfillmentLast ? `(terakhir ${formatDate(c.fulfillmentLast)})` : "")}
      {item(c.docs.podOk && c.docs.pcaOk, "POD & PCA sudah di-drop?", c.docs.missing.length ? `(kurang: ${c.docs.missing.join(", ")})` : "")}
    </ul>
  );
}

function KpiBlock({ card, big = false }: { card: CardModel; big?: boolean }) {
  if (card.projectKpis.length) {
    return (
<div className="table-wrap">
      <table className={big ? "big-table" : ""}>
        <thead>
          <tr>
            <th>KPI Project Klien</th>
            <th>Target</th>
            <th>Aktual</th>
            <th>RAG</th>
          </tr>
        </thead>
        <tbody>
          {card.projectKpis.map((k) => {
            const rag = projectKpiRag(k);
            return (
              <tr key={k.id}>
                <td>{k.name}</td>
                <td>{k.target_value ?? "—"} {k.unit}</td>
                <td>{k.actual_value ?? "—"} {k.unit}</td>
                <td>{rag ? <Pill tone={RAG_TONE[rag]}>{RAG_LABEL[rag]}</Pill> : "—"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      </div>
    );
  }
  return (
    <div className={`kpi-mini ${big ? "big" : ""}`}>
      {card.kpis.map((k) => (
        <div key={k.def.id} className={`kpi-mini-item status-${k.status}`} title={k.detail}>
          <span className="small muted">{k.def.code}</span>
          <span className="kpi-mini-name">{k.def.name}</span>
          <Pill tone={STATUS_TONE[k.status]}>{k.display}</Pill>
          {big && <span className="small muted">{STATUS_LABEL[k.status]}</span>}
        </div>
      ))}
    </div>
  );
}

function ClientCard({ card, meeting, onSaved }: { card: CardModel; meeting: string; onSaved: () => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const [rag, setRag] = useState<Rag>(card.rag);
  const [issue, setIssue] = useState(card.item?.issue ?? card.lastWeek?.issue ?? "");
  const [actionPlan, setActionPlan] = useState(card.item?.action_plan ?? card.lastWeek?.action_plan ?? "");
  const [pic, setPic] = useState(card.item?.pic ?? card.lastWeek?.pic ?? card.pics.join(", "));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setError(null);
    const { error } = await getSupabase()
      .from("control_tower_items")
      .upsert(
        { client_id: card.client.id, meeting_date: meeting, rag, issue: issue || null, action_plan: actionPlan || null, pic: pic || null },
        { onConflict: "client_id,meeting_date" },
      );
    setBusy(false);
    if (error) setError(error.message);
    else {
      setEditing(false);
      await onSaved();
    }
  }

  return (
    <section className={`card ct-card rag-${card.rag}`}>
      <div className="toolbar">
        <div>
          <h3>{card.client.name}</h3>
          <p className="muted small">
            PMO: {card.pics.join(", ") || "—"}
            {card.backups.length > 0 && ` · Backup: ${card.backups.join(", ")}`}
          </p>
        </div>
        <div className="actions">
          <AccessPill access={card.access} />
          <Pill tone={RAG_TONE[card.rag]}>
            {RAG_LABEL[card.rag]}
            {!card.ragSaved && (card.detail ? " (otomatis)" : " (belum diisi)")}
          </Pill>
          {card.canEdit && !editing && (
            <button className="secondary small-btn" onClick={() => setEditing(true)}>
              Edit problem / action plan
            </button>
          )}
        </div>
      </div>

      <div className="ct-grid">
        {card.detail ? (
        <div>
          <h4>Checklist Jumat</h4>
          <Checklist c={card.checklist} />
          {card.flags.length > 0 && (
            <>
              <h4>Red flag</h4>
              <ul className="plain">
                {card.flags.map((f, i) => (
                  <li key={i} className={f.level === "red" ? "text-danger" : "warn-text"}>
                    {f.level === "red" ? <IconFlag size={15} /> : <IconAlert size={15} />} <span>{f.text}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
        ) : (
          <p className="muted small read-only-note">
            Checklist Jumat &amp; red flag hanya terlihat oleh PMO klien ini dan BM.
          </p>
        )}
        <div>
          {editing && card.canEdit ? (
            <div className="form">
              <label>
                RAG
                <select value={rag} onChange={(e) => setRag(e.target.value as Rag)}>
                  <option value="green">Green</option>
                  <option value="amber">Amber</option>
                  <option value="red">Red</option>
                </select>
              </label>
              <label>
                Problem / Issue
                <textarea rows={3} value={issue} onChange={(e) => setIssue(e.target.value)} />
              </label>
              <label>
                Action Plan
                <textarea rows={3} value={actionPlan} onChange={(e) => setActionPlan(e.target.value)} />
              </label>
              <label>
                PIC
                <input value={pic} onChange={(e) => setPic(e.target.value)} />
              </label>
              {error && <p className="error">{error}</p>}
              <div className="actions">
                <button onClick={save} disabled={busy}>
                  {busy ? "Menyimpan…" : "Simpan"}
                </button>
                <button className="secondary" onClick={() => setEditing(false)}>
                  Batal
                </button>
              </div>
            </div>
          ) : (
            <IssueView card={card} />
          )}
        </div>
      </div>
      {(card.projectKpis.length > 0 || card.detail) && (
        <>
          <h4>{card.projectKpis.length ? "KPI Project Klien" : "KPI PMO"}</h4>
          <KpiBlock card={card} />
        </>
      )}
    </section>
  );
}

const ACCESS_PILL: Record<CardModel["access"], { tone: "blue" | "grey" | "amber"; text: string } | null> = {
  manager: null,
  main: { tone: "blue", text: "Klien Anda" },
  secondary: { tone: "amber", text: "Backup · read-only" },
  view: { tone: "grey", text: "Read-only" },
};

function AccessPill({ access }: { access: CardModel["access"] }) {
  const p = ACCESS_PILL[access];
  return p ? <Pill tone={p.tone}>{p.text}</Pill> : null;
}

function IssueView({ card }: { card: CardModel }) {
  const it = card.item;
  return (
    <dl className="issue">
      <dt>Problem</dt>
      <dd>{it?.issue || <span className="muted">— belum diisi untuk meeting ini{card.lastWeek?.issue ? ` (minggu lalu: ${card.lastWeek.issue})` : ""}</span>}</dd>
      <dt>Action Plan</dt>
      <dd>{it?.action_plan || <span className="muted">—</span>}</dd>
      <dt>PIC</dt>
      <dd>{it?.pic || <span className="muted">—</span>}</dd>
    </dl>
  );
}

function Presentation({
  cards,
  index,
  meeting,
  onIndex,
  onExit,
}: {
  cards: CardModel[];
  index: number;
  meeting: string;
  onIndex: (i: number) => void;
  onExit: () => void;
}) {
  const card = cards[index];
  const next = useCallback(() => onIndex(Math.min(index + 1, cards.length - 1)), [index, cards.length, onIndex]);
  const prev = useCallback(() => onIndex(Math.max(index - 1, 0)), [index, onIndex]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight" || e.key === "PageDown" || e.key === " ") next();
      else if (e.key === "ArrowLeft" || e.key === "PageUp") prev();
      else if (e.key === "Escape") onExit();
    };
    const onFs = () => {
      if (!document.fullscreenElement) onExit();
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("fullscreenchange", onFs);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("fullscreenchange", onFs);
    };
  }, [next, prev, onExit]);

  return (
    <div className={`presentation rag-${card.rag}`}>
      <header className="presentation-head">
        <span>Weekly Meeting · Senin {formatDate(meeting)}</span>
        <span>
          Klien {index + 1}/{cards.length}
        </span>
      </header>
      <div className="presentation-title">
        <h1>{card.client.name}</h1>
        <Pill tone={RAG_TONE[card.rag]}>{RAG_LABEL[card.rag]}</Pill>
      </div>
      <p className="muted">PMO: {card.pics.join(", ") || "—"}</p>
      <div className="presentation-grid">
        <div>
          <IssueView card={card} />
          {card.flags.length > 0 && (
            <ul className="plain flags-big">
              {card.flags.map((f, i) => (
                <li key={i} className={f.level === "red" ? "text-danger" : "warn-text"}>
                  {f.level === "red" ? <IconFlag size={22} /> : <IconAlert size={22} />} <span>{f.text}</span>
                </li>
              ))}
            </ul>
          )}
          {!card.checklist.ready && <p className="text-danger">Checklist Jumat belum lengkap</p>}
        </div>
        <div>
          <KpiBlock card={card} big />
        </div>
      </div>
      <footer className="presentation-foot">
        <button className="secondary" onClick={prev} disabled={index === 0}>
          <IconArrowLeft /> Sebelumnya
        </button>
        <button onClick={next} disabled={index === cards.length - 1}>
          Next Klien <IconArrowRight />
        </button>
        <button className="secondary" onClick={onExit}>
          Keluar <span className="kbd-hint">(Esc)</span>
        </button>
      </footer>
    </div>
  );
}
