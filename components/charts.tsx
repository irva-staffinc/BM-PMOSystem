"use client";

/**
 * Chart kecil tanpa library: SVG/HTML murni, mengikuti design token di globals.css.
 * Semua nilai yang tampil di tooltip juga ada di label / tabel, jadi tooltip tidak wajib.
 */
import { useState, type ReactNode } from "react";
import type { Status } from "@/lib/kpi";

export const STATUS_ORDER: Status[] = ["on_track", "at_risk", "off_track", "na"];

/* ---------- Tooltip bersama ---------- */

interface Tip {
  x: number;
  y: number;
  content: ReactNode;
}

function useTip() {
  const [tip, setTip] = useState<Tip | null>(null);
  const node = tip ? (
    <div className="viz-tip" style={{ left: tip.x, top: tip.y }} role="status">
      {tip.content}
    </div>
  ) : null;
  return { tip: node, show: setTip, hide: () => setTip(null) };
}

/** Posisi tooltip relatif terhadap `.viz` terdekat. */
function at(el: Element, cx: number, cy: number) {
  const box = (el.closest(".viz") as HTMLElement).getBoundingClientRect();
  return { x: cx - box.left, y: cy - box.top };
}

/* ---------- Meter: nilai vs target ---------- */

export function Meter({ value, target, status, label }: { value: number; target: number; status: Status; label: string }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div
      className={`meter meter-${status}`}
      role="meter"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(v)}
      aria-label={label}
    >
      <span className="meter-fill" style={{ width: `${v}%` }} />
      {target < 100 && <span className="meter-target" style={{ left: `${target}%` }} title={`Target ${target}%`} />}
    </div>
  );
}

/* ---------- Sparkline: tren beberapa bulan ---------- */

export interface SparkPoint {
  label: string;
  value: number | null;
  display: string;
}

export function Sparkline({ points, name }: { points: SparkPoint[]; name: string }) {
  const { tip, show, hide } = useTip();
  const W = 72;
  const H = 30;
  const P = 5;
  const n = points.length;
  const x = (i: number) => P + (i * (W - 2 * P)) / Math.max(1, n - 1);
  const y = (v: number) => H - P - (Math.max(0, Math.min(100, v)) / 100) * (H - 2 * P);

  // Garis putus jika ada bulan tanpa data.
  const segs: string[] = [];
  let cur = "";
  points.forEach((p, i) => {
    if (p.value === null) {
      if (cur) segs.push(cur);
      cur = "";
    } else cur += `${cur ? "L" : "M"}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`;
  });
  if (cur) segs.push(cur);

  const known = points.filter((p) => p.value !== null).length;
  const summary = points.map((p) => `${p.label} ${p.display}`).join(", ");

  // Tren baru bermakna jika minimal 2 bulan punya nilai.
  if (known < 2) return null;

  function move(e: React.PointerEvent<SVGSVGElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    const rel = ((e.clientX - r.left) / r.width) * W;
    const i = Math.max(0, Math.min(n - 1, Math.round(((rel - P) / (W - 2 * P)) * (n - 1))));
    const p = points[i];
    const pos = at(e.currentTarget, r.left + (x(i) / W) * r.width, r.top);
    show({
      ...pos,
      content: (
        <>
          <strong>{p.display}</strong>
          <span>{p.label}</span>
        </>
      ),
    });
  }

  return (
    <div className="viz spark">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        width={W}
        height={H}
        role="img"
        aria-label={`Tren ${name}: ${summary}`}
        onPointerMove={move}
        onPointerLeave={hide}
      >
        <line x1={P} x2={W - P} y1={y(100)} y2={y(100)} className="spark-ref" />
        {segs.map((d, i) => (
          <path key={i} d={d} className="spark-line" />
        ))}
        {points.map((p, i) =>
            p.value !== null && (i === n - 1 || segs.length > 1) ? (
              <circle
                key={i}
                cx={x(i)}
                cy={y(p.value)}
                r={i === n - 1 ? 4 : 2.5}
                className={i === n - 1 ? "spark-end" : "spark-dot"}
              />
            ) : null,
        )}
      </svg>
      <span className="spark-caption">{n} bln</span>
      {tip}
    </div>
  );
}

/* ---------- Segmented bar: jumlah KPI per status ---------- */

export function StatusBar({
  counts,
  labels,
}: {
  counts: Record<Status, number>;
  labels: Record<Status, string>;
}) {
  const { tip, show, hide } = useTip();
  const total = STATUS_ORDER.reduce((a, s) => a + counts[s], 0);
  const summary = STATUS_ORDER.map((s) => `${counts[s]} ${labels[s]}`).join(", ");
  return (
    <div className="viz status-bar-wrap">
      <div className="status-bar" role="img" aria-label={`Komposisi status ${total} KPI: ${summary}`}>
        {STATUS_ORDER.filter((s) => counts[s] > 0).map((s) => (
          <span
            key={s}
            className={`seg seg-${s}`}
            style={{ flexGrow: counts[s] }}
            tabIndex={0}
            aria-label={`${labels[s]}: ${counts[s]} KPI`}
            onPointerMove={(e) =>
              show({
                ...at(e.currentTarget, e.clientX, e.currentTarget.getBoundingClientRect().top),
                content: (
                  <>
                    <strong>{counts[s]} KPI</strong>
                    <span>
                      {labels[s]} · {Math.round((counts[s] / total) * 100)}%
                    </span>
                  </>
                ),
              })
            }
            onFocus={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              show({
                ...at(e.currentTarget, r.left + r.width / 2, r.top),
                content: (
                  <>
                    <strong>{counts[s]} KPI</strong>
                    <span>{labels[s]}</span>
                  </>
                ),
              });
            }}
            onPointerLeave={hide}
            onBlur={hide}
          />
        ))}
      </div>
      <ul className="legend">
        {STATUS_ORDER.map((s) => (
          <li key={s}>
            <span className={`key key-${s}`} />
            <strong>{counts[s]}</strong> {labels[s]}
          </li>
        ))}
      </ul>
      {tip}
    </div>
  );
}

/* ---------- Stacked columns: status KPI per bulan ---------- */

export interface StatusColumn {
  label: string;
  counts: Record<Status, number>;
  current?: boolean;
}

export function StatusColumns({ columns, labels }: { columns: StatusColumn[]; labels: Record<Status, string> }) {
  const { tip, show, hide } = useTip();
  const max = Math.max(1, ...columns.map((c) => STATUS_ORDER.reduce((a, s) => a + c.counts[s], 0)));
  const ticks = [0, Math.ceil(max / 2), max];

  function tipFor(c: StatusColumn) {
    return (
      <>
        <span>{c.label}</span>
        {STATUS_ORDER.map((s) => (
          <span key={s} className="tip-row">
            <i className={`tip-key key-${s}`} />
            <strong>{c.counts[s]}</strong> {labels[s]}
          </span>
        ))}
      </>
    );
  }

  return (
    <div className="viz cols">
      <div className="cols-plot">
        <div className="cols-axis" aria-hidden>
          {ticks
            .slice()
            .reverse()
            .map((t) => (
              <span key={t} style={{ bottom: `${(t / max) * 100}%` }}>
                {t}
              </span>
            ))}
        </div>
        <div className="cols-area">
          {ticks.map((t) => (
            <span key={t} className="cols-grid" style={{ bottom: `${(t / max) * 100}%` }} />
          ))}
          {columns.map((c) => {
            const summary = STATUS_ORDER.map((s) => `${c.counts[s]} ${labels[s]}`).join(", ");
            return (
              <div
                key={c.label}
                className={`col${c.current ? " is-current" : ""}`}
                tabIndex={0}
                aria-label={`${c.label}: ${summary}`}
                onPointerMove={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  show({ ...at(e.currentTarget, r.left + r.width / 2, r.top + 8), content: tipFor(c) });
                }}
                onFocus={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  show({ ...at(e.currentTarget, r.left + r.width / 2, r.top + 8), content: tipFor(c) });
                }}
                onPointerLeave={hide}
                onBlur={hide}
              >
                <div className="col-stack">
                  {STATUS_ORDER.filter((s) => c.counts[s] > 0).map((s) => (
                    <span key={s} className={`seg seg-${s}`} style={{ height: `${(c.counts[s] / max) * 100}%` }} />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <div className="cols-labels" aria-hidden style={{ gridTemplateColumns: `22px repeat(${columns.length}, 1fr)` }}>
        <span />
        {columns.map((c) => (
          <span key={c.label} className={c.current ? "is-current" : ""}>
            {c.label}
          </span>
        ))}
      </div>
      {tip}
    </div>
  );
}

/* ---------- Bar list: nilai per klien vs target ---------- */

export interface BarRow {
  id: string;
  name: string;
  value: number | null;
  display: string;
  status: Status;
  note?: string;
}

export function BarList({
  rows,
  max,
  target,
  targetLabel,
  empty,
}: {
  rows: BarRow[];
  max: number;
  target: number;
  targetLabel: string;
  empty: string;
}) {
  const { tip, show, hide } = useTip();
  if (rows.length === 0) return <p className="muted small">{empty}</p>;
  const sorted = [...rows].sort((a, b) => (b.value ?? -1) - (a.value ?? -1));
  const tPos = (target / max) * 100;
  return (
    <div className="viz barlist">
      <ul>
        {sorted.map((r) => {
          const w = r.value === null ? 0 : Math.max(0, Math.min(100, (r.value / max) * 100));
          const content = (
            <>
              <strong>{r.display}</strong>
              <span>
                {r.name}
                {r.note ? ` · ${r.note}` : ""}
              </span>
            </>
          );
          return (
            <li
              key={r.id}
              tabIndex={0}
              aria-label={`${r.name}: ${r.display}${r.note ? `, ${r.note}` : ""}`}
              onPointerMove={(e) => {
                const track = e.currentTarget.querySelector(".bar-track") as HTMLElement;
                const tr = track.getBoundingClientRect();
                show({ ...at(e.currentTarget, tr.left + (tr.width * Math.max(w, 6)) / 100, tr.top), content });
              }}
              onFocus={(e) => {
                const tr = (e.currentTarget.querySelector(".bar-track") as HTMLElement).getBoundingClientRect();
                show({ ...at(e.currentTarget, tr.left + (tr.width * Math.max(w, 6)) / 100, tr.top), content });
              }}
              onPointerLeave={hide}
              onBlur={hide}
            >
              <span className="bar-name">{r.name}</span>
              <span className="bar-track">
                {r.value !== null && <span className={`bar-fill seg-${r.status}`} style={{ width: `${w}%` }} />}
                <span className="bar-target" style={{ left: `${tPos}%` }} />
              </span>
              <span className={`bar-value${r.value === null ? " muted" : ""}`}>{r.display}</span>
            </li>
          );
        })}
      </ul>
      <p className="barlist-foot">
        <span className="target-key" /> {targetLabel}
      </p>
      {tip}
    </div>
  );
}
