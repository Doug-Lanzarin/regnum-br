import { useEffect, useMemo, useRef, useState } from "react";
import { t, LOCALE } from "../i18n.js";
import { compactFort, mergeHistory, REALM_KEYS } from "../warHistory.js";

// mesmas cores de reino do resto do site; nunca aparecem sozinhas (sempre com o nome do reino)
const REALM = {
  alsius: { label: "Alsius", color: "#7cb8f0" },
  ignis: { label: "Ignis", color: "#ff8a50" },
  syrtis: { label: "Syrtis", color: "#6fd67f" },
};

const HOUR = 3600_000;
const DAY = 24 * HOUR;
const PERIODS = [
  { id: "24h", label: "24 h", ms: DAY },
  { id: "7d", label: t("7 dias"), ms: 7 * DAY },
  { id: "30d", label: t("30 dias"), ms: 30 * DAY },
  { id: "90d", label: t("90 dias"), ms: 90 * DAY },
];

const nf = new Intl.NumberFormat(LOCALE);
const dayFmt = new Intl.DateTimeFormat(LOCALE, { day: "2-digit", month: "2-digit" });
const wdayFmt = new Intl.DateTimeFormat(LOCALE, { weekday: "short", day: "2-digit", month: "2-digit" });
const hourFmt = new Intl.DateTimeFormat(LOCALE, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const fullFmt = new Intl.DateTimeFormat(LOCALE, {
  weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1).replace(/[.,]/g, "");
const hh = (h) => `${String(h).padStart(2, "0")}h`;

/** histórico salvo no site, recarregado a cada 2 min com a página visível */
function useHistory() {
  const [hist, setHist] = useState(null);
  useEffect(() => {
    let alive = true;
    const load = async () => {
      if (document.hidden) return;
      try {
        const res = await fetch(`./api/warlog?hist=1&t=${Math.floor(Date.now() / 120_000)}`);
        if (res.ok && alive) setHist(await res.json());
      } catch {
        /* sem histórico: os gráficos usam só o log atual */
      }
    };
    load();
    const id = setInterval(load, 120_000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);
  return hist;
}

/** largura do elemento (para os gráficos SVG se ajustarem ao celular) */
function useWidth() {
  const ref = useRef(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

/** índices do eixo x com rótulo: sem repetir a mesma data e com ao menos 46 px entre eles */
function tickIndexes(labels, x) {
  const out = new Set();
  let last = -Infinity;
  const end = x(labels.length - 1);
  labels.forEach((l, i) => {
    if (i > 0 && l === labels[i - 1]) return;
    if (x(i) - last < 46 || (i < labels.length - 1 && end - x(i) < 46)) return;
    out.add(i);
    last = x(i);
  });
  if (labels.length && !out.has(labels.length - 1) && labels[labels.length - 1] !== labels[labels.length - 2]) out.add(labels.length - 1);
  return out;
}

const niceMax = (v) => {
  if (v <= 4) return 4;
  const p = 10 ** Math.floor(Math.log10(v));
  const m = [1, 2, 2.5, 5, 10].find((x) => x * p >= v);
  return m * p;
};

function Card({ title, sub, children, wide }) {
  return (
    <section className={`wc-card ${wide ? "wide" : ""}`}>
      <header className="wc-card-head">
        <h4>{title}</h4>
        {sub && <p>{sub}</p>}
      </header>
      {children}
    </section>
  );
}

function Legend({ items }) {
  return (
    <ul className="wc-legend">
      {items.map((it) => (
        <li key={it.label}>
          <span className={`wc-key ${it.kind ?? ""}`} style={{ "--c": it.color }} />
          {it.label}
        </li>
      ))}
    </ul>
  );
}

/** linhas com cruz + dica ao passar o dedo/mouse; step = degraus (domínio do mapa) */
function LineChart({ labels, tips, series, yMax, step, height = 190, unit, partialLast }) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState(null);
  const pad = { l: 30, r: 54, t: 10, b: 24 };
  const n = labels.length;
  const W = Math.max(width, 260);
  const iw = W - pad.l - pad.r;
  const ih = height - pad.t - pad.b;
  const top = yMax ?? niceMax(Math.max(1, ...series.flatMap((s) => s.values)));
  const x = (i) => pad.l + (n <= 1 ? iw / 2 : (i / (n - 1)) * iw);
  const y = (v) => pad.t + ih - (v / top) * ih;
  const ticks = [0, top / 2, top];
  const showAt = tickIndexes(labels, x);

  const path = (vals) =>
    vals
      .map((v, i) => {
        if (!step || i === 0) return `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
        return `H${x(i).toFixed(1)}V${y(v).toFixed(1)}`;
      })
      .join("");

  // rótulos no fim das linhas, afastados para não se sobreporem
  const ends = series
    .map((s) => ({ id: s.id, label: s.label, v: s.values[n - 1] ?? 0, y: y(s.values[n - 1] ?? 0) }))
    .sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 13) ends[i].y = ends[i - 1].y + 13;

  const onMove = (ev) => {
    const box = ev.currentTarget.getBoundingClientRect();
    const px = ev.clientX - box.left;
    const i = Math.round(((px - pad.l) / iw) * (n - 1));
    setHover(Math.min(n - 1, Math.max(0, i)));
  };

  return (
    <div className="wc-plot" ref={ref}>
      {width > 0 && (
        <svg
          width={W}
          height={height}
          role="img"
          aria-label={series.map((s) => `${s.label}: ${s.values[n - 1] ?? 0}`).join(", ")}
          onPointerMove={onMove}
          onPointerDown={onMove}
          onPointerLeave={() => setHover(null)}
        >
          {ticks.map((v) => (
            <g key={v}>
              <line className="wc-gridline" x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} />
              <text className="wc-axis" x={pad.l - 6} y={y(v) + 4} textAnchor="end">
                {nf.format(Math.round(v))}
              </text>
            </g>
          ))}
          {labels.map((l, i) =>
            showAt.has(i) ? (
              <text key={i} className="wc-axis" x={x(i)} y={height - 6} textAnchor={i === n - 1 ? "end" : i === 0 ? "start" : "middle"}>
                {l}
              </text>
            ) : null,
          )}
          {hover !== null && <line className="wc-cross" x1={x(hover)} x2={x(hover)} y1={pad.t} y2={pad.t + ih} />}
          {series.map((s) => {
            const cut = partialLast && n > 2 ? n - 1 : n;
            return (
              <g key={s.id} stroke={REALM[s.id].color} fill="none" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round">
                <path d={path(s.values.slice(0, cut))} />
                {cut < n && (
                  <path d={`M${x(n - 2).toFixed(1)},${y(s.values[n - 2]).toFixed(1)}L${x(n - 1).toFixed(1)},${y(s.values[n - 1]).toFixed(1)}`} strokeDasharray="3 4" opacity="0.7" />
                )}
              </g>
            );
          })}
          {hover !== null &&
            series.map((s) => (
              <circle key={s.id} cx={x(hover)} cy={y(s.values[hover] ?? 0)} r="4" fill={REALM[s.id].color} stroke="var(--surface)" strokeWidth="2" />
            ))}
          {ends.map((e) => (
            <text key={e.id} className="wc-end" x={W - pad.r + 6} y={e.y + 4} fill="var(--ink-2)">
              <tspan fill={REALM[e.id].color}>●</tspan> {e.label}
            </text>
          ))}
        </svg>
      )}
      {hover !== null && (
        <div className="wc-tip" style={{ left: Math.min(Math.max(x(hover), 70), W - 70) }}>
          <strong>
            {tips[hover]}
            {partialLast && hover === n - 1 ? ` · ${t("parcial")}` : ""}
          </strong>
          {[...series]
            .sort((a, b) => (b.values[hover] ?? 0) - (a.values[hover] ?? 0))
            .map((s) => (
              <span key={s.id}>
                <i style={{ background: REALM[s.id].color }} />
                {s.label} <b>{nf.format(s.values[hover] ?? 0)}</b>
                {unit ? ` ${unit}` : ""}
              </span>
            ))}
        </div>
      )}
    </div>
  );
}

/** áreas empilhadas: a soma é sempre o total de fortes (fatia do mapa de cada reino) */
function StackChart({ labels, tips, series, total, height = 200 }) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState(null);
  const pad = { l: 30, r: 10, t: 8, b: 24 };
  const n = labels.length;
  const W = Math.max(width, 260);
  const iw = W - pad.l - pad.r;
  const ih = height - pad.t - pad.b;
  const x = (i) => pad.l + (n <= 1 ? 0 : (i / (n - 1)) * iw);
  const y = (v) => pad.t + ih - (v / total) * ih;
  const showAt = tickIndexes(labels, x);
  // base de cada camada (de baixo para cima)
  const base = series.map((_, k) => labels.map((__, i) => series.slice(0, k).reduce((acc, s) => acc + s.values[i], 0)));
  const area = (k) => {
    const lo = base[k];
    const hi = lo.map((b, i) => b + series[k].values[i]);
    const top = hi.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
    const bottom = lo.map((v, i) => `L${x(n - 1 - i).toFixed(1)},${y(lo[n - 1 - i]).toFixed(1)}`).join("");
    return `${top}${bottom}Z`;
  };
  const onMove = (ev) => {
    const box = ev.currentTarget.getBoundingClientRect();
    const i = Math.round(((ev.clientX - box.left - pad.l) / iw) * (n - 1));
    setHover(Math.min(n - 1, Math.max(0, i)));
  };
  const half = Math.round(total / 2);
  return (
    <div className="wc-plot" ref={ref}>
      <Legend items={series.map((s) => ({ label: s.label, color: REALM[s.id].color }))} />
      {width > 0 && n > 1 && (
        <svg
          width={W}
          height={height}
          role="img"
          aria-label={series.map((s) => `${s.label}: ${s.values[n - 1]}`).join(", ")}
          onPointerMove={onMove}
          onPointerDown={onMove}
          onPointerLeave={() => setHover(null)}
        >
          {series.map((s, k) => (
            <path key={s.id} d={area(k)} fill={REALM[s.id].color} fillOpacity="0.78" stroke="var(--surface-alt)" strokeWidth="1.5" strokeLinejoin="round" />
          ))}
          {[0, half, total].map((v) => (
            <text key={v} className="wc-axis" x={pad.l - 6} y={y(v) + 4} textAnchor="end">
              {v}
            </text>
          ))}
          <line className="wc-gridline" x1={pad.l} x2={W - pad.r} y1={y(half)} y2={y(half)} strokeDasharray="2 4" />
          {labels.map((l, i) =>
            showAt.has(i) ? (
              <text key={i} className="wc-axis" x={x(i)} y={height - 6} textAnchor={i === n - 1 ? "end" : i === 0 ? "start" : "middle"}>
                {l}
              </text>
            ) : null,
          )}
          {hover !== null && <line className="wc-cross solid" x1={x(hover)} x2={x(hover)} y1={pad.t} y2={pad.t + ih} />}
        </svg>
      )}
      {hover !== null && (
        <div className="wc-tip" style={{ left: Math.min(Math.max(x(hover), 70), W - 70), top: 30 }}>
          <strong>{tips[hover]}</strong>
          {[...series].reverse().map((s) => (
            <span key={s.id}>
              <i style={{ background: REALM[s.id].color }} />
              {s.label} <b>{s.values[hover].toLocaleString(LOCALE, { maximumFractionDigits: 1 })}</b>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

/** tabela alternativa (acessibilidade) para os gráficos de linha */
function DataTable({ labels, series }) {
  return (
    <details className="wc-table">
      <summary>{t("Ver em tabela")}</summary>
      <div className="wc-table-scroll">
        <table>
          <thead>
            <tr>
              <th />
              {series.map((s) => (
                <th key={s.id} style={{ color: REALM[s.id].color }}>{s.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {labels.map((l, i) => (
              <tr key={i}>
                <th scope="row">{l}</th>
                {series.map((s) => (
                  <td key={s.id}>{nf.format(s.values[i] ?? 0)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

/** barras empilhadas por reino: tomados do inimigo + recuperados */
function ConquestBars({ period }) {
  const rows = REALM_KEYS.map((r) => {
    const f = period?.[r]?.forts ?? {};
    return { r, cap: f.captured ?? 0, rec: f.recovered ?? 0, most: f.mostCaptured };
  });
  const max = Math.max(1, ...rows.map((x) => x.cap + x.rec));
  return (
    <>
      <Legend
        items={[
          { label: t("Tomados do inimigo"), color: "var(--ink-2)" },
          { label: t("Recuperados"), color: "var(--ink-2)", kind: "soft" },
        ]}
      />
      <div className="wc-bars">
        {rows.map((x) => (
          <div key={x.r} className="wc-bar-row" style={{ "--c": REALM[x.r].color }}>
            <span className="wc-bar-name">{REALM[x.r].label}</span>
            <div className="wc-bar-track">
              {x.cap > 0 && (
                <span className="wc-seg" style={{ width: `${(x.cap / max) * 100}%` }} title={`${REALM[x.r].label}: ${x.cap} ${t("tomados do inimigo")}`}>
                  {x.cap}
                </span>
              )}
              {x.rec > 0 && (
                <span className="wc-seg soft" style={{ width: `${(x.rec / max) * 100}%` }} title={`${REALM[x.r].label}: ${x.rec} ${t("recuperados")}`}>
                  {x.rec}
                </span>
              )}
            </div>
            <b className="wc-bar-total">{nf.format(x.cap + x.rec)}</b>
            {x.most?.name && (
              <span className="wc-bar-note">
                {t("Mais tomado: {f} ({n}×)", { f: x.most.name.replace(/^Fort /, ""), n: x.most.count })}
              </span>
            )}
          </div>
        ))}
      </div>
    </>
  );
}

/** barras divergentes: à esquerda o que o reino sofreu, à direita o que ele fez */
function SplitBars({ rows, leftLabel, rightLabel }) {
  const max = Math.max(1, ...rows.flatMap((x) => [x.left, x.right]));
  return (
    <div className="wc-split">
      <div className="wc-split-head">
        <span>{leftLabel}</span>
        <span />
        <span>{rightLabel}</span>
      </div>
      {rows.map((x) => (
        <div key={x.r} className="wc-split-row" style={{ "--c": REALM[x.r].color }}>
          <div className="wc-split-side left">
            <b>{x.left}</b>
            {x.left > 0 && <span className="wc-seg soft" style={{ width: `${(x.left / max) * 100}%` }} />}
          </div>
          <span className="wc-split-name">{REALM[x.r].label}</span>
          <div className="wc-split-side">
            {x.right > 0 && <span className="wc-seg" style={{ width: `${(x.right / max) * 100}%` }} />}
            <b>{x.right}</b>
          </div>
        </div>
      ))}
    </div>
  );
}

/** mapa de calor: atividade por hora do dia (no fuso do navegador) */
function Heatmap({ byHour }) {
  const [hover, setHover] = useState(null);
  const off = Math.round(-new Date().getTimezoneOffset() / 60);
  const rows = REALM_KEYS.map((r) => {
    const utc = byHour?.[r] ?? Array(24).fill(0);
    const local = Array(24).fill(0);
    utc.forEach((v, h) => (local[(((h + off) % 24) + 24) % 24] += v));
    return { r, local };
  });
  const max = Math.max(1, ...rows.flatMap((x) => x.local));
  // janela de 3 h com mais atividade por reino
  const peak = (arr) => {
    let best = 0;
    let at = 0;
    for (let h = 0; h < 24; h++) {
      const s = arr[h] + arr[(h + 1) % 24] + arr[(h + 2) % 24];
      if (s > best) [best, at] = [s, h];
    }
    return at;
  };
  const total = Array(24).fill(0).map((_, h) => rows.reduce((s, x) => s + x.local[h], 0));
  let quiet = 0;
  for (let h = 0; h < 24; h++) {
    const s = total[h] + total[(h + 1) % 24] + total[(h + 2) % 24];
    const q = total[quiet] + total[(quiet + 1) % 24] + total[(quiet + 2) % 24];
    if (s < q) quiet = h;
  }
  return (
    <>
      <div className="wc-heat" onPointerLeave={() => setHover(null)}>
        {rows.map((x) => (
          <div key={x.r} className="wc-heat-row" style={{ "--c": REALM[x.r].color }}>
            <span className="wc-heat-name">{REALM[x.r].label}</span>
            <div className="wc-heat-cells">
              {x.local.map((v, h) => (
                <span
                  key={h}
                  className={`wc-cell ${hover?.r === x.r && hover?.h === h ? "on" : ""}`}
                  style={{ "--a": `${Math.round(8 + (v / max) * 92)}%` }}
                  onPointerEnter={() => setHover({ r: x.r, h, v })}
                  onPointerDown={() => setHover({ r: x.r, h, v })}
                  title={`${REALM[x.r].label} · ${hh(h)}–${hh((h + 1) % 24)}: ${v}`}
                />
              ))}
            </div>
          </div>
        ))}
        <div className="wc-heat-row axis">
          <span />
          <div className="wc-heat-cells">
            {Array.from({ length: 24 }, (_, h) => (
              <span key={h} className="wc-heat-hour">{h % 3 === 0 ? hh(h) : ""}</span>
            ))}
          </div>
        </div>
      </div>
      <p className="wc-heat-read">
        {hover
          ? t("{r} às {h}: {n} eventos nos últimos 7 dias", { r: REALM[hover.r].label, h: hh(hover.h), n: hover.v })
          : t("Toque numa hora para ver o número de eventos.")}
      </p>
      <ul className="wc-facts">
        {rows.map((x) => {
          const p = peak(x.local);
          return (
            <li key={x.r} style={{ "--c": REALM[x.r].color }}>
              <i />
              {t("{r} ataca mais entre {a} e {b}", { r: REALM[x.r].label, a: hh(p), b: hh((p + 3) % 24) })}
            </li>
          );
        })}
        <li className="calm">
          <i />
          {t("Horário mais calmo: {a} às {b}", { a: hh(quiet), b: hh((quiet + 3) % 24) })}
        </li>
      </ul>
    </>
  );
}

/** quem toma de quem: linhas = quem tomou, colunas = de quem */
function Rivalry({ rows }) {
  const m = REALM_KEYS.map(() => [0, 0, 0]);
  for (const e of rows) if (e[3] >= 0 && e[3] !== e[2]) m[e[2]][e[3]]++;
  const max = Math.max(1, ...m.flat());
  const top = m.flatMap((row, a) => row.map((v, b) => ({ a, b, v }))).sort((p, q) => q.v - p.v)[0];
  return (
    <>
      <table className="wc-matrix">
        <thead>
          <tr>
            <th className="corner">{t("tomou ↓ de →")}</th>
            {REALM_KEYS.map((r) => (
              <th key={r} style={{ color: REALM[r].color }}>{REALM[r].label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {REALM_KEYS.map((a, i) => (
            <tr key={a}>
              <th scope="row" style={{ color: REALM[a].color }}>{REALM[a].label}</th>
              {REALM_KEYS.map((b, j) =>
                i === j ? (
                  <td key={b} className="self">—</td>
                ) : (
                  <td
                    key={b}
                    style={{ "--c": REALM[a].color, "--a": `${Math.round(6 + (m[i][j] / max) * 50)}%` }}
                    title={t("{a} tomou {n} fortes de {b}", { a: REALM[a].label, b: REALM[b].label, n: m[i][j] })}
                  >
                    {m[i][j]}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
      {top?.v > 0 && (
        <p className="wc-note">
          {t("Maior rivalidade: {a} tomou {n} fortes de {b}.", {
            a: REALM[REALM_KEYS[top.a]].label,
            b: REALM[REALM_KEYS[top.b]].label,
            n: top.v,
          })}
        </p>
      )}
    </>
  );
}

/** fortes que mais trocaram de dono, com a fatia de cada reino que tomou */
function Contested({ rows, names }) {
  const map = new Map();
  for (const e of rows) {
    const c = map.get(e[1]) ?? [0, 0, 0];
    c[e[2]]++;
    map.set(e[1], c);
  }
  const list = [...map.entries()]
    .map(([id, c]) => ({ id, c, n: c[0] + c[1] + c[2] }))
    .sort((a, b) => b.n - a.n)
    .slice(0, 6);
  const max = Math.max(1, ...list.map((x) => x.n));
  if (!list.length) return <p className="wc-empty">{t("Sem trocas de fortes neste período.")}</p>;
  return (
    <>
      <Legend items={REALM_KEYS.map((r) => ({ label: t("{r} tomou", { r: REALM[r].label }), color: REALM[r].color }))} />
      <div className="wc-bars">
        {list.map((x) => (
          <div key={x.id} className="wc-bar-row">
            <span className="wc-bar-name">{(names.get(x.id) ?? `#${x.id}`).replace(/^Fort /, "").replace(/ Castle$/, " ♜")}</span>
            <div className="wc-bar-track">
              {x.c.map((v, i) =>
                v ? (
                  <span
                    key={i}
                    className="wc-seg"
                    style={{ "--c": REALM[REALM_KEYS[i]].color, width: `${(v / max) * 100}%` }}
                    title={`${REALM[REALM_KEYS[i]].label}: ${v}`}
                  >
                    {v / max > 0.12 ? v : ""}
                  </span>
                ) : null,
              )}
            </div>
            <b className="wc-bar-total">{x.n}</b>
          </div>
        ))}
      </div>
    </>
  );
}

/** Painel de estatísticas acima dos logs */
export default function WarCharts({ monitor, now }) {
  const [periodId, setPeriodId] = useState(() => {
    try {
      return localStorage.getItem("regnum-br:wc-period") || "7d";
    } catch {
      return "7d";
    }
  });
  const period = PERIODS.find((p) => p.id === periodId) ?? PERIODS[1];
  const choose = (id) => {
    setPeriodId(id);
    try {
      localStorage.setItem("regnum-br:wc-period", id);
    } catch {
      /* sem armazenamento */
    }
  };
  const saved = useHistory();
  const stats = monitor?.stats;
  const sp = stats?.periods?.[period.id];
  const forts = monitor?.status?.forts ?? [];
  const names = useMemo(() => new Map(forts.map((f) => [f.id, f.name])), [forts]);

  // histórico salvo + trocas mais recentes do log que ainda não chegaram ao servidor
  const hist = useMemo(() => {
    const live = mergeHistory(saved, monitor?.status?.eventsLog ?? [], now) ?? saved;
    if (live) return live;
    const f = (monitor?.status?.eventsLog ?? []).map(compactFort).filter(Boolean).sort((a, b) => a[0] - b[0]);
    return { since: f[0]?.[0] ?? null, f };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saved, monitor?.status?.eventsLog, Math.floor(now / 60_000)]);

  const since = hist.since ? hist.since * 1000 : now;
  const start = Math.max(now - period.ms, since);
  const inRange = useMemo(() => hist.f.filter((e) => e[0] * 1000 >= start), [hist, start]);
  const partial = since > now - period.ms + HOUR;

  // conquistas por hora (24 h) ou por dia (demais períodos)
  const timeline = useMemo(() => {
    const hourly = period.id === "24h";
    const buckets = [];
    if (hourly) {
      const end = new Date(now).setMinutes(0, 0, 0);
      for (let b = end - 23 * HOUR; b <= end; b += HOUR) buckets.push(b);
    } else {
      const d0 = new Date(start);
      d0.setHours(0, 0, 0, 0);
      for (let d = new Date(d0); d.getTime() <= now; d.setDate(d.getDate() + 1)) buckets.push(d.getTime());
    }
    const values = REALM_KEYS.map(() => Array(buckets.length).fill(0));
    for (const e of inRange) {
      const ms = e[0] * 1000;
      let i = buckets.length - 1;
      while (i > 0 && buckets[i] > ms) i--;
      if (buckets[i] <= ms) values[e[2]][i]++;
    }
    return {
      labels: buckets.map((b) => (hourly ? hh(new Date(b).getHours()) : dayFmt.format(new Date(b)))),
      tips: buckets.map((b) => (hourly ? `${hourFmt.format(new Date(b))}–${hourFmt.format(new Date(b + HOUR))}` : cap(wdayFmt.format(new Date(b))))),
      series: REALM_KEYS.map((r, i) => ({ id: r, label: REALM[r].label, values: values[i] })),
    };
  }, [inRange, period.id, start, now]);

  // domínio do mapa: média de fortes/castelos de cada reino em cada intervalo (ponderada pelo tempo)
  const domain = useMemo(() => {
    const owner = new Map(forts.map((f) => [f.id, f.owner]));
    if (!owner.size) return null;
    const stepMs = period.ms <= DAY ? HOUR : period.ms <= 7 * DAY ? 4 * HOUR : 12 * HOUR;
    // volta ao estado do começo do período desfazendo as trocas (da mais nova para a mais antiga)
    const desc = [...inRange].sort((a, b) => b[0] - a[0]);
    for (const e of desc) if (e[3] >= 0) owner.set(e[1], REALM_KEYS[e[3]]);
    const count = () => REALM_KEYS.map((r) => [...owner.values()].filter((o) => o === r).length);
    const asc = desc.reverse();
    const edges = [];
    for (let s = start; s < now; s += stepMs) edges.push(s);
    let k = 0;
    const avgs = [];
    for (const s0 of edges) {
      const s1 = Math.min(s0 + stepMs, now);
      const acc = [0, 0, 0];
      let t0 = s0;
      const add = (until) => {
        const c = count();
        c.forEach((v, i) => (acc[i] += v * (until - t0)));
        t0 = until;
      };
      while (k < asc.length && asc[k][0] * 1000 < s1) {
        add(Math.max(t0, asc[k][0] * 1000));
        owner.set(asc[k][1], REALM_KEYS[asc[k][2]]);
        k++;
      }
      add(s1);
      avgs.push(acc.map((v) => Math.round((v / Math.max(1, s1 - s0)) * 10) / 10));
    }
    const hourly = period.ms <= DAY;
    return {
      labels: edges.map((s) => (hourly ? hh(new Date(s).getHours()) : dayFmt.format(new Date(s)))),
      tips: edges.map((s) => `${cap(fullFmt.format(new Date(s)))}–${hourFmt.format(new Date(Math.min(s + stepMs, now)))}`),
      series: REALM_KEYS.map((r, i) => ({ id: r, label: REALM[r].label, values: avgs.map((c) => c[i]) })),
      total: owner.size,
    };
  }, [forts, inRange, period.ms, start, now]);

  // destaques do período (números do monitor)
  const highlight = (get) => {
    const best = REALM_KEYS.map((r) => ({ r, v: sp?.[r] ? get(sp[r]) ?? 0 : 0 })).sort((a, b) => b.v - a.v)[0];
    return best?.v > 0 ? best : null;
  };
  const topConq = highlight((d) => (d.forts?.captured ?? 0) + (d.forts?.recovered ?? 0));
  const topInv = highlight((d) => d.invasions?.count);
  const topGem = highlight((d) => d.gems?.stolen?.count);
  const totalSwaps = REALM_KEYS.reduce((s, r) => s + (sp?.[r]?.forts?.captured ?? 0) + (sp?.[r]?.forts?.recovered ?? 0), 0);

  if (!sp && !hist.f.length) return null;
  const periodNote = partial
    ? t("Gráficos do histórico com dados desde {d}.", { d: cap(fullFmt.format(new Date(since))) })
    : null;

  return (
    <section className="panel wc">
      <div className="wc-head">
        <h3 className="lwl-title">{t("Estatísticas da guerra")}</h3>
        <div className="lwl-filters wc-periods" role="group" aria-label={t("Período")}>
          {PERIODS.map((p) => (
            <button key={p.id} type="button" className={`lwl-chip ${p.id === period.id ? "on" : ""}`} aria-pressed={p.id === period.id} onClick={() => choose(p.id)}>
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {periodNote && <p className="wc-note wc-since">{periodNote}</p>}

      {sp && (
        <div className="wc-kpis">
          <div className="wc-kpi">
            <span>{t("Trocas de fortes")}</span>
            <strong>{nf.format(totalSwaps)}</strong>
            <small>{t("≈ {n} por dia", { n: nf.format(Math.round(totalSwaps / (period.ms / DAY))) })}</small>
          </div>
          {[
            [t("Mais conquistas"), topConq],
            [t("Mais invasões"), topInv],
            [t("Mais gemas roubadas"), topGem],
          ].map(([label, best]) => (
            <div key={label} className="wc-kpi" style={{ "--c": best ? REALM[best.r].color : "var(--muted)" }}>
              <span>{label}</span>
              <strong className="realm">{best ? REALM[best.r].label : "—"}</strong>
              <small>{best ? nf.format(best.v) : t("ninguém")}</small>
            </div>
          ))}
        </div>
      )}

      <div className="wc-grid">
        {sp && (
          <Card title={t("Fortes conquistados por reino")} sub={t("Tomados do inimigo + recuperados, {p}", { p: period.label })}>
            <ConquestBars period={sp} />
          </Card>
        )}

        <Card title={t("Conquistas ao longo do tempo")} sub={period.id === "24h" ? t("Por hora, últimas 24 h") : t("Por dia")}>
          <LineChart {...timeline} unit={t("fortes")} partialLast />
          <DataTable labels={timeline.tips} series={timeline.series} />
        </Card>

        {domain && (
          <Card wide title={t("Domínio do mapa")} sub={t("Média de fortes e castelos em posse de cada reino (total {n})", { n: domain.total })}>
            <StackChart {...domain} />
            <DataTable labels={domain.tips} series={domain.series} />
          </Card>
        )}

        <Card title={t("Quem toma de quem")} sub={t("Fortes tomados no período")}>
          <Rivalry rows={inRange} />
        </Card>

        <Card title={t("Fortes mais disputados")} sub={t("Vezes que trocaram de dono")}>
          <Contested rows={inRange} names={names} />
        </Card>

        {sp && (
          <Card title={t("Invasões")} sub={t("Entradas em território inimigo, {p}", { p: period.label })}>
            <SplitBars
              leftLabel={t("sofridas")}
              rightLabel={t("feitas")}
              rows={REALM_KEYS.map((r) => ({ r, left: sp[r]?.invasions?.invaded?.count ?? 0, right: sp[r]?.invasions?.count ?? 0 }))}
            />
          </Card>
        )}

        {sp && (
          <Card title={t("Gemas")} sub={t("Gemas roubadas e recuperadas, {p}", { p: period.label })}>
            <SplitBars
              leftLabel={t("recuperadas")}
              rightLabel={t("roubadas")}
              rows={REALM_KEYS.map((r) => ({ r, left: sp[r]?.gems?.recovered?.count ?? 0, right: sp[r]?.gems?.stolen?.count ?? 0 }))}
            />
          </Card>
        )}

        {stats?.byHourUtc7d?.activity && (
          <Card wide title={t("Horários de ataque")} sub={t("Atividade por hora nos últimos 7 dias, no seu fuso")}>
            <Heatmap byHour={stats.byHourUtc7d.activity} />
          </Card>
        )}
      </div>
    </section>
  );
}
