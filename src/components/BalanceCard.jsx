import { useMemo, useState } from 'react'
import { computeBalance, mergeWishes, SEED_WISHES, wishesFromEvents, WINDOW_MS } from '../balance.js'

const REALM = {
  alsius: { label: 'Alsius', color: '#7cb8f0' },
  ignis: { label: 'Ignis', color: '#ff8a50' },
  syrtis: { label: 'Syrtis', color: '#6fd67f' },
}

const fmt = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  weekday: 'short',
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
})
const when = (ms) => {
  const s = fmt.format(new Date(ms)).replace(/[.,]/g, '')
  return s.charAt(0).toUpperCase() + s.slice(1)
}
const shortFmt = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
})
const short = (ms) => shortFmt.format(new Date(ms)).replace(',', '')

function daysLeft(ms, now) {
  const d = Math.ceil((ms - now) / 86_400_000)
  return d <= 1 ? 'hoje' : `em ${d} dias`
}

/** Card "Balanço": nível de cada reino pelos desejos do dragão dos últimos 10 dias */
export default function BalanceCard({ monitor, now }) {
  const [open, setOpen] = useState(false)
  const minute = Math.floor(now / 60_000)

  const wishes = useMemo(
    () => mergeWishes(monitor?.wishes ?? [], wishesFromEvents(monitor?.status?.eventsLog), SEED_WISHES),
    [monitor],
  )
  const balances = useMemo(() => computeBalance(wishes, minute * 60_000), [wishes, minute])
  const recent = wishes.filter((w) => w.at >= now - WINDOW_MS)

  return (
    <section className="panel bal">
      <div className="lwl-head">
        <h3 className="lwl-title">Balanço</h3>
      </div>
      <p className="lwl-sub">Pelos desejos do dragão dos últimos 10 dias · sobe só às 21:00, cai na hora de um desejo</p>

      <div className="bal-grid">
        {balances.map((b) => (
          <div key={b.realm} className="bal-col" style={{ '--realm-color': REALM[b.realm].color }}>
            <span className="bal-realm">{REALM[b.realm].label}</span>
            <span className={`bal-tier t${b.tier}`}>{b.tier}</span>
            <span className="bal-detail">
              {b.wishCount} {b.wishCount === 1 ? 'desejo' : 'desejos'}
            </span>
            {b.tier === 2 && b.topEnemy && (
              <span className="bal-detail warn">
                {REALM[b.topEnemy.realm].label}: {b.topEnemy.count} desejos
              </span>
            )}
            <span className="bal-next">
              {b.nextChange !== null ? (
                <>
                  vira <b>{b.nextTier}</b> {daysLeft(b.nextChange, now)}
                  <small>{when(b.nextChange)}</small>
                </>
              ) : (
                'sem mudança prevista'
              )}
            </span>
          </div>
        ))}
      </div>

      <button type="button" className="panel-link" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        {open ? 'Esconder desejos' : `Ver desejos (${recent.length})`}
      </button>
      {open && (
        <ul className="bal-wishes">
          {recent.map((w) => (
            <li key={`${w.realm}-${w.at}`} style={{ '--realm-color': REALM[w.realm].color }}>
              <span className="bal-when">{short(w.at)}</span>
              <span aria-hidden="true">🐉</span>
              <span>
                <b>{REALM[w.realm].label}</b> fez um desejo do dragão
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
