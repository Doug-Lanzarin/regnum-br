import { useMemo, useState } from "react";
import { t, tWar, LOCALE } from "../i18n.js";

// mesmas cores de reino usadas no resto do site (mapa de guerra e épicos)
const REALM = {
  alsius: { label: "Alsius", color: "#7cb8f0" },
  ignis: { label: "Ignis", color: "#ff8a50" },
  syrtis: { label: "Syrtis", color: "#6fd67f" },
};
const REALMS = ["alsius", "ignis", "syrtis"];

const FILTERS = [
  { id: "all", label: t("Todos"), test: () => true },
  { id: "forts", label: t("Fortes"), test: (e) => e.type === "fort" },
  {
    id: "invasions",
    label: t("Invasões"),
    test: (e) => e.type === "fort" && e.invasion,
  },
  { id: "gems", label: t("Gemas"), test: (e) => e.type === "gem" },
  { id: "relics", label: t("Relíquias"), test: (e) => e.type === "relic" },
  { id: "wishes", label: t("Desejos"), test: (e) => e.type === "wish" },
];

const PAGE = 20;

/** agrupa eventos (já do mais novo para o mais antigo) por dia */
function groupByDay(list, now) {
  const map = new Map();
  for (const e of list) {
    const k = dayLabel(eventTime(e), now);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(e);
  }
  return [...map.entries()];
}
const MAX = 100;

const dateFmt = new Intl.DateTimeFormat(LOCALE, {
  hourCycle: "h23",
  weekday: "short",
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});
const formatWhen = (ms) => {
  const s = dateFmt.format(new Date(ms)).replace(/[.,]/g, "");
  return s.charAt(0).toUpperCase() + s.slice(1);
};

function ago(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return t("há {x}", { x: `${s} s` });
  const m = Math.floor(s / 60);
  if (m < 60) return t("há {x}", { x: `${m} min` });
  const h = Math.floor(m / 60);
  if (h < 24) return t("há {x}", { x: `${h} h${m % 60 ? ` ${m % 60} min` : ""}` });
  return t("há {x}", { x: `${Math.floor(h / 24)} d` });
}

function iconOf(e) {
  if (e.type === "fort")
    return e.invasion ? "⚠️" : e.action === "recovered" ? "🛡️" : "🏰";
  if (e.type === "gem") return e.action === "recovered" ? "✨" : "💎";
  if (e.type === "relic") return e.action === "altar" ? "🏛️" : "📦";
  if (e.type === "wish") return "🐉";
  if (e.type === "source") return e.action === "recovered" ? "✅" : "⛔";
  return "•";
}

const timeFmt = new Intl.DateTimeFormat(LOCALE, {
  hourCycle: "h23",
  hour: "2-digit",
  minute: "2-digit",
});
const dayFmt = new Intl.DateTimeFormat(LOCALE, {
  weekday: "long",
  day: "2-digit",
  month: "2-digit",
});

/** "Hoje", "Ontem" ou "terça-feira, 01/12" */
function dayLabel(ms, now) {
  const start = (x) => new Date(new Date(x).toDateString()).getTime();
  const diff = Math.round((start(now) - start(ms)) / 86400000);
  if (diff === 0) return t("Hoje");
  if (diff === 1) return t("Ontem");
  const s = dayFmt.format(new Date(ms));
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** tira emojis e prefixos repetidos do começo (o ícone já aparece ao lado) */
const cleanMessage = (msg = "") =>
  msg
    .replace(/^[\p{Extended_Pictographic}\uFE0F\u200D\s]+/u, "")
    .replace(/^INVASÃO:\s*/i, "")
    .trim();

/** pinta os nomes dos reinos com a cor de cada um */
function Message({ text }) {
  const parts = text.split(/(Alsius|Ignis|Syrtis)/g);
  return parts.map((p, i) =>
    REALM[p.toLowerCase()] ? (
      <b key={i} style={{ color: REALM[p.toLowerCase()].color }}>
        {p}
      </b>
    ) : (
      p
    ),
  );
}

const TYPE_LABEL = {
  fort: (e) =>
    e.invasion
      ? t("Invasão")
      : e.action === "recovered"
        ? t("Forte recuperado")
        : t("Forte capturado"),
  gem: (e) => (e.action === "recovered" ? t("Gema recuperada") : t("Gema roubada")),
  relic: (e) =>
    e.action === "altar" ? t("Relíquia no altar") : t("Relíquia em trânsito"),
  wish: () => t("Desejo do dragão"),
  source: (e) =>
    e.action === "recovered" ? t("Fonte normalizada") : t("Fonte fora do ar"),
};

const eventTime = (e) => (e.at ? Date.parse(e.at) : (e.date ?? 0) * 1000);

// Conquistas = fortes tomados de outro reino + fortes próprios recuperados
const METRICS = [
  {
    id: "forts",
    label: t("Conquistas"),
    icon: "⚔️",
    get: (d) => (d.forts?.captured ?? 0) + (d.forts?.recovered ?? 0),
  },
  { id: "inv", label: t("Invasões"), icon: "⚠️", get: (d) => d.invasions?.count },
  { id: "gems", label: t("Gemas"), icon: "💎", get: (d) => d.gems?.stolen?.count },
  { id: "wish", label: t("Desejos"), icon: "🐉", get: (d) => d.wishes?.count },
];

function Summary24h({ stats }) {
  const p = stats?.periods?.["24h"];
  if (!p) return null;
  return (
    <div className="lwl-summary">
      <span className="lwl-label">{t("Últimas 24 h")}</span>
      <table className="lwl-table">
        <thead>
          <tr>
            <th aria-label={t("Indicador")} />
            {REALMS.map((r) => (
              <th key={r} style={{ color: REALM[r].color }}>
                {REALM[r].label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {METRICS.map((m) => (
            <tr key={m.id}>
              <th scope="row">
                <span aria-hidden="true">{m.icon}</span> {m.label}
              </th>
              {REALMS.map((r) => {
                const v = p[r] ? (m.get(p[r]) ?? 0) : 0;
                return (
                  <td key={r} className={v ? "" : "zero"}>
                    {v}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Card "Logs da guerra": só aparece quando o monitor local responde */
export default function LocalWarLog({ now, monitor }) {
  const [filter, setFilter] = useState("all");
  const [expanded, setExpanded] = useState(false);

  const events = useMemo(() => {
    const list = monitor?.status?.eventsLog ?? [];
    const f = FILTERS.find((x) => x.id === filter) ?? FILTERS[0];
    return list.filter(f.test).slice(0, MAX);
  }, [monitor, filter]);

  if (!monitor) return null;
  const { status, stats } = monitor;
  const generated = status.generatedAt
    ? Date.parse(status.generatedAt)
    : (status.generated ?? 0) * 1000;
  // o enviador manda ao menos um sinal de vida a cada 5 min; sem nada há 7 min = PC/monitor desligado
  const fresh = now - generated < 7 * 60_000;
  const shown = expanded ? events : events.slice(0, PAGE);

  return (
    <section className="panel lwl">
      <div className="lwl-head">
        <h3 className="lwl-title">{t("Logs da guerra")}</h3>
        <span className={`lwl-live ${fresh ? "" : "off"}`}>
          <span className="lwl-dot" /> {fresh ? t("ao vivo") : t("monitor offline")}
          {monitor.via === "local" ? " · local" : ""}
        </span>
      </div>
      <p className="lwl-sub">
        {t("Atualizado {x}", { x: ago(now - generated) })}
        {status.source?.ok === false && (
          <span className="lwl-warn"> · {t("fonte oficial fora do ar")}</span>
        )}
      </p>

      <Summary24h stats={stats} />

      <div className="lwl-filters" role="group" aria-label={t("Filtrar eventos")}>
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            className={`lwl-chip ${f.id === filter ? "on" : ""}`}
            aria-pressed={f.id === filter}
            onClick={() => {
              setFilter(f.id);
              setExpanded(false);
            }}
          >
            {f.label}
          </button>
        ))}
      </div>

      {events.length === 0 ? (
        <p className="lwl-empty">{t("Nenhuma mudança registrada ainda.")}</p>
      ) : (
        <div className="lwl-days">
          {groupByDay(shown, now).map(([day, list]) => (
            <div key={day} className="lwl-day">
              <h4 className="lwl-day-title">{day}</h4>
              <ul className="lwl-list">
                {list.map((e, i) => {
                  const at = eventTime(e);
                  const realm = REALM[e.owner] ?? REALM[e.location];
                  const label = TYPE_LABEL[e.type]?.(e);
                  return (
                    <li
                      key={e.id ?? `${at}-${i}`}
                      className={`lwl-item ${e.invasion ? "invasion" : ""} ${e.type === "source" ? "source" : ""}`}
                      style={{
                        "--realm-color": realm?.color ?? "var(--muted)",
                      }}
                    >
                      <span className="lwl-icon" aria-hidden="true">
                        {iconOf(e)}
                      </span>
                      <div className="lwl-text">
                        <span className="lwl-meta">
                          {label && <span className="lwl-type">{label}</span>}
                          <time
                            dateTime={new Date(at).toISOString()}
                            title={formatWhen(at)}
                          >
                            {timeFmt.format(new Date(at))} · {ago(now - at)}
                          </time>
                        </span>
                        <span className="lwl-msg">
                          <Message text={tWar(cleanMessage(e.message))} />
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      )}

      {events.length > PAGE && (
        <button
          type="button"
          className="panel-link"
          onClick={() => setExpanded((v) => !v)}
        >
          {expanded ? t("Ver menos") : t("Ver mais ({n})", { n: events.length - PAGE })}
        </button>
      )}
    </section>
  );
}
