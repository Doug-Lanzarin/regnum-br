import { useEffect, useMemo, useRef, useState } from 'react'
import { computeBalance, mergeWishes, SEED_WISHES, wishesFromEvents, WINDOW_MS } from './balance.js'
import { BOSSES } from './bosses.js'
import { t, LOCALE } from './i18n.js'
import { wallTimers } from './wallTimers.js'

const REALM_COLOR = Object.fromEntries(BOSSES.map((b) => [b.realm, b.color]))
const REALMS = ['Alsius', 'Ignis', 'Syrtis']
const NEUTRAL = '#5b6577'
const REFRESH_MS = 60_000
const OFFICIAL_PAGE = 'https://www.championsofregnum.com/index.php?l=1&sec=3'
const mapUrl = (world, version) =>
  `https://www.championsofregnum.com/ranking/data/${world}/gen_map.jpg?v=${version}`

const timeFmt = new Intl.DateTimeFormat(LOCALE, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

const secFmt = new Intl.DateTimeFormat(LOCALE, { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })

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
      title={owner ? t('Gema com {r}', { r: owner }) : t('Gema livre')}
    />
  )
}

const brtFmt = new Intl.DateTimeFormat(LOCALE, {
  hourCycle: 'h23',
  timeZone: 'America/Sao_Paulo',
  weekday: 'short',
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
})
const brtWhen = (ms) => {
  const s = brtFmt.format(new Date(ms)).replace(/[.,]/g, '')
  return s.charAt(0).toUpperCase() + s.slice(1)
}
const wishFmt = new Intl.DateTimeFormat(LOCALE, {
  hourCycle: 'h23',
  timeZone: 'America/Sao_Paulo',
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
})
// dia do calendário em Brasília (a virada do balanço é às 21:00 de Brasília)
const brtDayKey = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' })
const brtDayNumber = (ms) => Date.parse(`${brtDayKey.format(new Date(ms))}T00:00:00Z`) / 86_400_000
const inDays = (ms, now) => {
  const d = Math.round(brtDayNumber(ms) - brtDayNumber(now))
  if (d <= 0) return t('hoje 21h')
  if (d === 1) return t('amanhã')
  return t('em {n} d', { n: d })
}

// posição do brasão de cada Grande Muralha no mapa oficial (500×500), em %
const WALL_SPOTS = { 4: [28.4, 33], 8: [67.2, 31], 12: [38.2, 65.2] }
const cap = (r) => r.charAt(0).toUpperCase() + r.slice(1)

function Dragon() {
  return (
    <svg className="wd-dragon" viewBox="0 0 48 36" aria-hidden="true">
      <g className="wd-body">
        <path className="wd-wing wd-wing-back" d="M22 16 L25 4 Q27 8 30 7 L35 3 Q35 9 38 10 L41 9 Q37 15 33 18 Z" />
        <path d="M29 22 C35 24 39 26 42 23 C44 21 43 18 45.5 16.5 C45 19.5 47 22 44.5 25.5 C41 29.5 34 28.5 28 25.5 Z" />
        <path d="M13 17 C16 13.5 25 15 30 19 C33 21.5 32 26.5 27.5 27.5 C22 28.5 16 26.5 14 23 Z" />
        <path d="M16.5 24 L14.5 30.5 L12 31.5 L17 31.5 L19.5 25.5 Z" />
        <path d="M25.5 26 L27.5 30.5 L25.5 31.5 L30.5 31.5 L29.5 25.5 Z" />
        <path d="M17 19 C14 16 13 13 12.5 10.5 C11 8.5 8 8.5 5.5 9.5 L2 11.5 L2.5 13 L6.5 12.6 L5 14.2 L9.5 13.6 C10.5 17 12 20.5 14.5 23 Z" />
        <path d="M10 9 L11 5 L12.6 9.8 Z" />
        <path className="wd-wing" d="M19 17 L19 1 Q22.5 5.5 25 4.5 L31 0 Q31 7 34 8.5 L38.5 7.5 Q33 14 26 18.5 Z" />
      </g>
    </svg>
  )
}

/** "~12 min" (sem segundos: o monitor lê o jogo a cada ~30 s) */
const approx = (ms) => `~${Math.max(1, Math.ceil(ms / 60_000))} min`

function wallLabel(w, now) {
  const left = w.endsAt != null ? w.endsAt - now : null
  if (w.phase === 'counting') return t('vulnera em {x}', { x: approx(left) })
  if (w.phase === 'paused') return t('vulnerando (pausado)')
  if (w.phase === 'open') return t('vulnerável {x}', { x: approx(left) })
  if (left == null) return t('capturada')
  return left > 0 ? t('capturada {x}', { x: approx(left) }) : t('voltando')
}

function wallTitle(w, now) {
  const r = cap(w.attacker)
  if (w.phase === 'counting' || w.phase === 'paused') return t('{r} está vulnerando a muralha {n}', { r, n: w.number }) + ' · ' + wallLabel(w, now)
  if (w.phase === 'open') return t('Muralha {n} vulnerável para {r}', { n: w.number, r }) + ' · ' + wallLabel(w, now)
  return t('Muralha {n} capturada por {r}', { n: w.number, r }) + ' · ' + wallLabel(w, now)
}

/** Dragão do reino atacante + tempo aproximado, perto do brasão de cada muralha */
function WallMarks({ walls, now }) {
  return walls
    .filter((w) => WALL_SPOTS[w.number])
    .map((w) => {
      const [x, y] = WALL_SPOTS[w.number]
      return (
        <div
          key={w.number}
          className={`wd wd-${w.phase}`}
          style={{ left: `${x}%`, top: `${y}%`, '--wd-color': REALM_COLOR[cap(w.attacker)] ?? NEUTRAL }}
          title={wallTitle(w, now)}
          role="img"
          aria-label={wallTitle(w, now)}
        >
          <Dragon />
          <span className="wd-pill">{wallLabel(w, now)}</span>
        </div>
      )
    })
}

/** Painel "Guerra": mapa + situação de cada reino (fortes, gemas, relíquias, balanço) */
export default function WarMap({ world, status, monitor, now }) {
  const { data, error, loading, checkedAt } = status
  const [imgFailed, setImgFailed] = useState(false)
  const [open, setOpen] = useState(null) // 'forts' | 'wishes' | null

  useEffect(() => setImgFailed(false), [world, data?.updated])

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
  // muralhas sendo vulneradas, vulneráveis ou capturadas (recalcula a cada 15 s)
  const tick = Math.floor(now / 15_000)
  const walls = useMemo(() => {
    const forts = (data?.realms ?? []).flatMap((x) => x.forts)
    const tierOf = (r) => balances.find((b) => b.realm === r)?.tier ?? 0
    return wallTimers(forts, monitor?.status?.eventsLog ?? [], tierOf, tick * 15_000)
  }, [data, monitor, balances, tick])
  const totalForts = realms.reduce((n, x) => n + x.forts.length, 0)
  const fromMonitor = data?.source === 'monitor'
  const toggle = (id) => setOpen((v) => (v === id ? null : id))

  return (
    <section className="panel wz">
      <div className="wz-head">
        <div>
          <h3 className="wz-title">{t('Guerra')} · {world === 'ra' ? 'Ra' : world}</h3>
          <span className="wz-updated">
            {data?.updated ? t('Status de {x}', { x: timeFmt.format(new Date(data.updated)) }) : loading ? t('Carregando…') : t('Status da guerra')}
            {checkedAt && (
              <>
                {' · '}
                <span className={`wz-live ${error ? 'off' : ''}`} />
                {fromMonitor ? t('ao vivo') : t('verificado às {x}', { x: secFmt.format(new Date(checkedAt)) })}
              </>
            )}
          </span>
        </div>
      </div>

      <div className="wz-map">
        {imgFailed ? (
          <div className="wz-map-fallback">{t('Não foi possível carregar o mapa agora.')}</div>
        ) : (
          <img
            src={mapUrl(world, data?.updated ?? Math.floor((checkedAt ?? Date.now()) / REFRESH_MS))}
            alt={t('Mapa de guerra')}
            width="500"
            height="500"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
          />
        )}
        {!imgFailed && <WallMarks walls={walls} now={now} />}
      </div>
      {walls.length > 0 && <p className="wd-note">{t('Tempos das muralhas aproximados: o monitor lê o jogo a cada 30 s.')}</p>}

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
                <span className="wp-sub">{t('fortes')}</span>
                {lost > 0 ? <span className="wp-lost">{lost > 1 ? t('{n} perdidos', { n: lost }) : t('1 perdido')}</span> : <span className="wp-ok">{t('intacto')}</span>}

                <span className="wz-gems wp-gems" aria-label={t('Gemas')}>
                  {(block?.gems ?? []).map((g, i) => (
                    <GemDot key={i} owner={g} />
                  ))}
                </span>

                <span className={`wp-relics ${transit.length ? 'moving' : ''}`}>
                  {transit.length ? t('{n} relíq. em trânsito', { n: transit.length }) : t('{n}/3 relíquias', { n: relicsHome })}
                </span>

                {bal && (
                  <div className="wp-bal" title={t('{n} desejos nos últimos 10 dias', { n: bal.wishCount })}>
                    <span className="wp-bal-label">{t('Balanço')}</span>
                    <span className={`wp-bal-tier t${bal.tier}`}>{bal.tier}</span>
                    <span className="wp-bal-next">
                      {bal.nextChange !== null ? (
                        <span title={t('{n} desejos · muda {when} (Brasília)', { n: bal.wishCount, when: brtWhen(bal.nextChange) })}>
                          → {bal.nextTier} {inDays(bal.nextChange, now)}
                        </span>
                      ) : (
                        t('estável')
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
            {t('Fortes')}
          </button>
          <button type="button" className={`lwl-chip ${open === 'wishes' ? 'on' : ''}`} aria-expanded={open === 'wishes'} onClick={() => toggle('wishes')}>
            {t('Desejos')} ({recentWishes.length})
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
                {t('Relíquias no altar:')} {relics.length ? relics.map((x) => x.name).join(', ') : t('nenhuma')}
                {transit?.length ? ` · ${t('em trânsito:')} ${transit.join(', ')}` : ''}
              </span>
            </div>
          ))}
        </div>
      )}

      {open === 'wishes' && (
        <div className="wp-wishes-box">
          <p className="wp-note">{t('O balanço só sobe na virada das 21:00 (Brasília); um desejo novo do próprio reino baixa na hora.')}</p>
          <ul className="bal-wishes">
            {recentWishes.map((w) => (
              <li key={`${w.realm}-${w.at}`} style={{ '--realm-color': REALM_COLOR[w.realm.charAt(0).toUpperCase() + w.realm.slice(1)] }}>
                <span className="bal-when">{wishFmt.format(new Date(w.at)).replace(',', '')}</span>
                <span aria-hidden="true">🐉</span>
                <span>
                  <b>{w.realm.charAt(0).toUpperCase() + w.realm.slice(1)}</b> {t('fez um desejo do dragão')}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {error && (
        <p className="wz-error">
          {data
            ? t('Não foi possível atualizar agora; mostrando o último status. Nova tentativa em 1 minuto.')
            : t('Não foi possível ler o status da guerra agora. Nova tentativa em 1 minuto.')}
        </p>
      )}

      <a className="wz-source" href={`${OFFICIAL_PAGE}&world=${world}`} target="_blank" rel="noreferrer">
        {fromMonitor ? t('Fonte: monitor Regnum BR ›') : t('Fonte: championsofregnum.com ›')}
      </a>
    </section>
  )
}
