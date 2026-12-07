import { useEffect, useMemo, useRef, useState } from 'react'
import { FORT_ICON_PATHS, FORT_POS, WALL_LINES, WAR_MAP_IMAGE, WAR_MAP_RATIO } from './warMapLayout.js'
import { computeBalance, mergeWishes, SEED_WISHES, wishesFromEvents, WINDOW_MS } from './balance.js'
import { BOSSES } from './bosses.js'

const REALM_COLOR = Object.fromEntries(BOSSES.map((b) => [b.realm, b.color]))
const REALMS = ['Alsius', 'Ignis', 'Syrtis']
const NEUTRAL = '#5b6577'
const REFRESH_MS = 60_000
const OFFICIAL_PAGE = 'https://www.championsofregnum.com/index.php?l=1&sec=3'

const timeFmt = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' })

const secFmt = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })

/**
 * Busca o status da warzone a cada minuto.
 * Fica no App (e não dentro do mapa) para continuar atualizando em qualquer aba.
 * Quando a página volta a ficar visível, atualiza na hora se passou mais de 1 minuto.
 */
export function useWarStatus(world) {
  const [state, setState] = useState({ world, data: null, error: false, loading: true, checkedAt: null })

  useEffect(() => {
    let alive = true
    let lastRun = 0
    let controller = null

    const load = async () => {
      lastRun = Date.now()
      controller?.abort()
      controller = new AbortController()
      try {
        const res = await fetch(`./api/wz?world=${world}&t=${Math.floor(lastRun / REFRESH_MS)}`, {
          cache: 'no-store',
          signal: controller.signal,
        })
        if (!res.ok) throw new Error(String(res.status))
        const data = await res.json()
        if (alive) setState({ world, data, error: false, loading: false, checkedAt: Date.now() })
      } catch (err) {
        if (alive && err.name !== 'AbortError') {
          setState((s) => ({ ...s, error: true, loading: false, checkedAt: Date.now() }))
        }
      }
    }

    setState({ world, data: null, error: false, loading: true, checkedAt: null })
    load()
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') load()
    }, REFRESH_MS)
    const onVisible = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastRun >= REFRESH_MS) load()
    }
    document.addEventListener('visibilitychange', onVisible)

    return () => {
      alive = false
      controller?.abort()
      clearInterval(id)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [world])

  return state
}

function GemDot({ owner }) {
  return (
    <span
      className="wz-gem"
      style={{ '--gem-color': owner ? REALM_COLOR[owner] : NEUTRAL }}
      title={owner ? `Gema com ${owner}` : 'Gema livre'}
    />
  )
}

const brtFmt = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  weekday: 'short',
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
})
const brtWhen = (ms) => {
  const t = brtFmt.format(new Date(ms)).replace(/[.,]/g, '')
  return t.charAt(0).toUpperCase() + t.slice(1)
}
const wishFmt = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
})
const inDays = (ms, now) => {
  const d = Math.ceil((ms - now) / 86_400_000)
  return d <= 1 ? 'hoje' : `em ${d} d`
}

/** Painel "Guerra": mapa + situação de cada reino (fortes, gemas, relíquias, balanço) */
export default function WarMap({ world, status, monitor, now }) {
  const { data, error, loading, checkedAt } = status
  const [open, setOpen] = useState(null) // 'forts' | 'wishes' | null

  // fortes que mudaram de dono na última atualização: pulsam por alguns segundos
  const prevOwners = useRef(null)
  const [changed, setChanged] = useState(() => new Set())
  useEffect(() => {
    if (!data?.realms) return
    const owners = new Map(data.realms.flatMap((x) => x.forts.map((f) => [f.name, f.owner])))
    if (prevOwners.current) {
      const diff = [...owners].filter(([n, o]) => prevOwners.current.get(n) && prevOwners.current.get(n) !== o).map(([n]) => n)
      if (diff.length) {
        setChanged(new Set(diff))
        const id = setTimeout(() => setChanged(new Set()), 8000)
        prevOwners.current = owners
        return () => clearTimeout(id)
      }
    }
    prevOwners.current = owners
  }, [data])

  // Balanço: desejos do dragão dos últimos 10 dias
  const minute = Math.floor(now / 60_000)
  const wishes = useMemo(
    () => mergeWishes(monitor?.wishes ?? [], wishesFromEvents(monitor?.status?.eventsLog), SEED_WISHES),
    [monitor],
  )
  const balances = useMemo(() => computeBalance(wishes, minute * 60_000), [wishes, minute])
  const recentWishes = wishes.filter((w) => w.at >= now - WINDOW_MS)

  const realms = data?.realms ?? []
  const totalForts = realms.reduce((n, x) => n + x.forts.length, 0)
  const fromMonitor = data?.source === 'monitor'
  const toggle = (id) => setOpen((v) => (v === id ? null : id))

  return (
    <section className="panel wz">
      <div className="wz-head">
        <div>
          <h3 className="wz-title">Guerra · {world === 'ra' ? 'Ra' : world}</h3>
          <span className="wz-updated">
            {data?.updated ? `Status de ${timeFmt.format(new Date(data.updated))}` : loading ? 'Carregando…' : 'Status da guerra'}
            {checkedAt && (
              <>
                {' · '}
                <span className={`wz-live ${error ? 'off' : ''}`} />
                {fromMonitor ? 'ao vivo' : `verificado às ${secFmt.format(new Date(checkedAt))}`}
              </>
            )}
          </span>
        </div>
      </div>

      <div className="wm" style={{ aspectRatio: WAR_MAP_RATIO }}>
        <img className="wm-base" src={WAR_MAP_IMAGE} alt="Mapa da zona de guerra" draggable="false" />
        <svg className="wm-walls" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {Object.entries(WALL_LINES).map(([r, [[x1, y1], [x2, y2]]]) => (
            <g key={r}>
              <line x1={x1} y1={y1} x2={x2} y2={y2} className="wm-wall-bg" />
              <line x1={x1} y1={y1} x2={x2} y2={y2} className="wm-wall" />
            </g>
          ))}
        </svg>
        <span className="wm-realm" style={{ left: '3%', top: '13%', '--realm-color': REALM_COLOR.Alsius }}>Alsius</span>
        <span className="wm-realm" style={{ right: '3%', top: '3%', '--realm-color': REALM_COLOR.Ignis }}>Ignis</span>
        <span className="wm-realm" style={{ left: '3%', bottom: '4%', '--realm-color': REALM_COLOR.Syrtis }}>Syrtis</span>
        {realms.flatMap((x) => x.forts).map((f) => {
          const at = FORT_POS[f.number]
          if (!at) return null
          const kind = f.kind === 'fort' ? 'keep' : f.kind
          const short = kind === 'wall' ? 'Muralha' : f.name.replace(/^Fort\s+/, '').replace(/\s+Castle$/, '')
          return (
            <span
              key={f.name}
              className={`wm-fort ${f.captured ? 'captured' : ''} ${changed.has(f.name) ? 'changed' : ''}`}
              style={{ left: `${at[0]}%`, top: `${at[1]}%`, '--owner-color': REALM_COLOR[f.owner] }}
              title={`${f.name} (${f.number}) · ${f.owner}${f.captured ? ` · capturado de ${f.home}` : ''}`}
            >
              <span className="wm-mark">
                <svg viewBox="0 0 512 512" className="wm-icon" aria-hidden="true">
                  <path d={FORT_ICON_PATHS[kind]} />
                </svg>
                <span className="wm-num">{f.number}</span>
              </span>
              <span className="wm-name">{short}</span>
            </span>
          )
        })}
      </div>

      {realms.length > 0 && (
        <div className="wp-grid">
          {REALMS.map((r) => {
            const block = realms.find((x) => x.realm === r)
            const held = realms.reduce((n, x) => n + x.forts.filter((f) => f.owner === r).length, 0)
            const lost = block ? block.forts.filter((f) => f.captured).length : 0
            const bal = balances.find((b) => b.realm === r.toLowerCase())
            const transit = block?.transit ?? []
            const relicsHome = block?.relics?.length ?? 0
            return (
              <div key={r} className="wp-realm" style={{ '--realm-color': REALM_COLOR[r] }}>
                <span className="wp-name">{r}</span>
                <div className="wp-forts">
                  <strong key={held} className="wz-score-num">
                    {held}
                  </strong>
                  <span>/{totalForts}</span>
                </div>
                <span className="wp-sub">fortes</span>
                {lost > 0 ? <span className="wp-lost">{lost} perdido{lost > 1 ? 's' : ''}</span> : <span className="wp-ok">intacto</span>}

                <span className="wz-gems wp-gems" aria-label="Gemas">
                  {(block?.gems ?? []).map((g, i) => (
                    <GemDot key={i} owner={g} />
                  ))}
                </span>

                <span className={`wp-relics ${transit.length ? 'moving' : ''}`}>
                  {transit.length ? `${transit.length} relíq. em trânsito` : `${relicsHome}/3 relíquias`}
                </span>

                {bal && (
                  <div className="wp-bal" title={`${bal.wishCount} desejos nos últimos 10 dias`}>
                    <span className="wp-bal-label">Balanço</span>
                    <span className={`wp-bal-tier t${bal.tier}`}>{bal.tier}</span>
                    <span className="wp-bal-next">
                      {bal.nextChange !== null ? (
                        <span title={`${bal.wishCount} desejos · muda ${brtWhen(bal.nextChange)} (Brasília)`}>
                          → {bal.nextTier} {inDays(bal.nextChange, now)}
                        </span>
                      ) : (
                        'estável'
                      )}
                    </span>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {realms.length > 0 && (
        <div className="wp-toggles">
          <button type="button" className={`lwl-chip ${open === 'forts' ? 'on' : ''}`} aria-expanded={open === 'forts'} onClick={() => toggle('forts')}>
            Fortes
          </button>
          <button type="button" className={`lwl-chip ${open === 'wishes' ? 'on' : ''}`} aria-expanded={open === 'wishes'} onClick={() => toggle('wishes')}>
            Desejos ({recentWishes.length})
          </button>
        </div>
      )}

      {open === 'forts' && (
        <div className="wz-realms">
          {realms.map(({ realm, relics, forts, transit }) => (
            <div key={realm} className="wz-realm" style={{ '--realm-color': REALM_COLOR[realm] }}>
              <div className="wz-realm-head">
                <span className="wz-realm-name">{realm}</span>
              </div>
              <ul className="wz-forts">
                {forts.map((f) => (
                  <li key={f.name} className={`${f.captured ? 'captured' : ''} ${changed.has(f.name) ? 'changed' : ''}`}>
                    <span className="wz-fort-num">{f.number}</span>
                    <span className="wz-fort-name">{f.name}</span>
                    <span className="wz-owner" style={{ '--owner-color': REALM_COLOR[f.owner] }}>
                      {f.owner}
                    </span>
                  </li>
                ))}
              </ul>
              <span className="wz-relics">
                Relíquias no altar: {relics.length ? relics.map((x) => x.name).join(', ') : 'nenhuma'}
                {transit?.length ? ` · em trânsito: ${transit.join(', ')}` : ''}
              </span>
            </div>
          ))}
        </div>
      )}

      {open === 'wishes' && (
        <div className="wp-wishes-box">
          <p className="wp-note">O balanço só sobe na virada das 21:00 (Brasília); um desejo novo do próprio reino baixa na hora.</p>
          <ul className="bal-wishes">
            {recentWishes.map((w) => (
              <li key={`${w.realm}-${w.at}`} style={{ '--realm-color': REALM_COLOR[w.realm.charAt(0).toUpperCase() + w.realm.slice(1)] }}>
                <span className="bal-when">{wishFmt.format(new Date(w.at)).replace(',', '')}</span>
                <span aria-hidden="true">🐉</span>
                <span>
                  <b>{w.realm.charAt(0).toUpperCase() + w.realm.slice(1)}</b> fez um desejo do dragão
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {error && (
        <p className="wz-error">
          {data
            ? 'Não foi possível atualizar agora; mostrando o último status. Nova tentativa em 1 minuto.'
            : 'Não foi possível ler o status da guerra agora. Nova tentativa em 1 minuto.'}
        </p>
      )}

      <a className="wz-source" href={`${OFFICIAL_PAGE}&world=${world}`} target="_blank" rel="noreferrer">
        {fromMonitor ? 'Fonte: monitor Regnum BR ›' : 'Fonte: championsofregnum.com ›'}
      </a>
    </section>
  )
}
