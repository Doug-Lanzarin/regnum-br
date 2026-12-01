import { useMemo, useState } from 'react'
import { useLocalMonitor } from '../hooks/useLocalMonitor.js'

// mesmas cores de reino usadas no resto do site (mapa de guerra e épicos)
const REALM = {
  alsius: { label: 'Alsius', color: '#7cb8f0' },
  ignis: { label: 'Ignis', color: '#ff8a50' },
  syrtis: { label: 'Syrtis', color: '#6fd67f' },
}
const REALMS = ['alsius', 'ignis', 'syrtis']

const FILTERS = [
  { id: 'all', label: 'Todos', test: () => true },
  { id: 'forts', label: 'Fortes', test: (e) => e.type === 'fort' },
  { id: 'invasions', label: 'Invasões', test: (e) => e.type === 'fort' && e.invasion },
  { id: 'gems', label: 'Gemas', test: (e) => e.type === 'gem' },
  { id: 'relics', label: 'Relíquias', test: (e) => e.type === 'relic' },
  { id: 'wishes', label: 'Desejos', test: (e) => e.type === 'wish' },
]

const PAGE = 20
const MAX = 100

const dateFmt = new Intl.DateTimeFormat('pt-BR', {
  weekday: 'short',
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
})
const formatWhen = (ms) => {
  const s = dateFmt.format(new Date(ms)).replace(/[.,]/g, '')
  return s.charAt(0).toUpperCase() + s.slice(1)
}

function ago(ms) {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 60) return `há ${s} s`
  const m = Math.floor(s / 60)
  if (m < 60) return `há ${m} min`
  const h = Math.floor(m / 60)
  if (h < 24) return `há ${h} h${m % 60 ? ` ${m % 60} min` : ''}`
  return `há ${Math.floor(h / 24)} d`
}

function iconOf(e) {
  if (e.type === 'fort') return e.invasion ? '⚠️' : e.action === 'recovered' ? '🛡️' : '🏰'
  if (e.type === 'gem') return e.action === 'recovered' ? '✨' : '💎'
  if (e.type === 'relic') return e.action === 'altar' ? '🏛️' : '📦'
  if (e.type === 'wish') return '🐉'
  if (e.type === 'source') return e.action === 'recovered' ? '✅' : '⛔'
  return '•'
}

const eventTime = (e) => (e.at ? Date.parse(e.at) : (e.date ?? 0) * 1000)

function Summary24h({ stats }) {
  const p = stats?.periods?.['24h']
  if (!p) return null
  return (
    <div className="lwl-summary">
      <span className="lwl-label">Últimas 24 h</span>
      <div className="lwl-summary-grid">
        {REALMS.map((r) => {
          const d = p[r]
          if (!d) return null
          return (
            <div key={r} className="lwl-realm" style={{ '--realm-color': REALM[r].color }}>
              <strong>{REALM[r].label}</strong>
              <dl>
                <div>
                  <dt>🏰 Fortes</dt>
                  <dd>{d.forts?.captured ?? 0}</dd>
                </div>
                <div>
                  <dt>⚠️ Invasões</dt>
                  <dd>{d.invasions?.count ?? 0}</dd>
                </div>
                <div>
                  <dt>💎 Gemas</dt>
                  <dd>{d.gems?.stolen?.count ?? 0}</dd>
                </div>
                <div>
                  <dt>🐉 Desejos</dt>
                  <dd>{d.wishes?.count ?? 0}</dd>
                </div>
              </dl>
            </div>
          )
        })}
      </div>
    </div>
  )
}

/** Card "Logs da guerra": só aparece quando o monitor local responde */
export default function LocalWarLog({ now }) {
  const monitor = useLocalMonitor()
  const [filter, setFilter] = useState('all')
  const [expanded, setExpanded] = useState(false)

  const events = useMemo(() => {
    const list = monitor?.status?.eventsLog ?? []
    const f = FILTERS.find((x) => x.id === filter) ?? FILTERS[0]
    return list.filter(f.test).slice(0, MAX)
  }, [monitor, filter])

  if (!monitor) return null
  const { status, stats } = monitor
  const generated = status.generatedAt ? Date.parse(status.generatedAt) : (status.generated ?? 0) * 1000
  const shown = expanded ? events : events.slice(0, PAGE)

  return (
    <section className="panel lwl">
      <div className="lwl-head">
        <h3 className="lwl-title">Logs da guerra</h3>
        <span className="lwl-live">
          <span className="lwl-dot" /> ao vivo · monitor local
        </span>
      </div>
      <p className="lwl-sub">
        Atualizado {ago(now - generated)}
        {status.source?.ok === false && <span className="lwl-warn"> · fonte oficial fora do ar</span>}
      </p>

      <Summary24h stats={stats} />

      <div className="lwl-filters" role="group" aria-label="Filtrar eventos">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            className={`lwl-chip ${f.id === filter ? 'on' : ''}`}
            aria-pressed={f.id === filter}
            onClick={() => {
              setFilter(f.id)
              setExpanded(false)
            }}
          >
            {f.label}
          </button>
        ))}
      </div>

      {events.length === 0 ? (
        <p className="lwl-empty">Nenhuma mudança registrada ainda.</p>
      ) : (
        <ul className="lwl-list">
          {shown.map((e, i) => {
            const t = eventTime(e)
            const realm = REALM[e.owner] ?? REALM[e.location]
            return (
              <li
                key={e.id ?? `${t}-${i}`}
                className={`lwl-item ${e.invasion ? 'invasion' : ''} ${e.type === 'source' ? 'source' : ''}`}
                style={{ '--realm-color': realm?.color ?? 'var(--muted)' }}
              >
                <span className="lwl-icon" aria-hidden="true">
                  {iconOf(e)}
                </span>
                <div className="lwl-text">
                  <span className="lwl-msg">{e.message}</span>
                  <span className="lwl-time">
                    {formatWhen(t)} · {ago(now - t)}
                  </span>
                </div>
              </li>
            )
          })}
        </ul>
      )}

      {events.length > PAGE && (
        <button type="button" className="panel-link" onClick={() => setExpanded((v) => !v)}>
          {expanded ? 'Ver menos' : `Ver mais (${events.length - PAGE})`}
        </button>
      )}
    </section>
  )
}
