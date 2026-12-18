import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { computeBalance, mergeWishes, SEED_WISHES, wishesFromEvents, WINDOW_MS } from './balance.js'
import { BOSSES } from './bosses.js'
import { t, LOCALE } from './i18n.js'
import { wallTimers } from './wallTimers.js'

const REALM_COLOR = Object.fromEntries(BOSSES.map((b) => [b.realm, b.color]))
const REALMS = ['Alsius', 'Ignis', 'Syrtis']
const NEUTRAL = '#5b6577'
const REFRESH_MS = 60_000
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

// silhueta do dragão (contornada do desenho de referência); a parte de cima da asa bate
const DRAGON_PATH =
  'M68.2 13.0 Q67.1 7.9 66.4 8.3 Q65.8 8.7 63.9 11.5 Q62.1 14.4 60.9 15.0 Q59.8 15.6 58.6 14.8 Q57.5 14.0 55.2 8.2 Q52.9 2.3 52.6 2.5 Q52.2 2.7 50.7 7.0 Q49.2 11.3 46.8 15.9 Q44.4 20.5 40.4 25.4 Q36.4 30.4 34.7 31.1 Q33.0 31.8 33.4 37.8 Q33.8 43.7 33.1 48.6 Q32.4 53.5 31.9 54.2 Q31.5 54.9 29.4 55.3 Q27.2 55.7 27.2 54.7 Q27.2 53.6 26.6 52.8 Q25.9 51.9 26.4 50.8 Q26.9 49.8 26.3 48.5 Q25.8 47.2 27.4 46.7 Q29.0 46.1 28.2 44.2 Q27.4 42.3 28.6 41.5 Q29.7 40.8 28.8 39.2 Q27.9 37.7 28.4 36.6 Q28.9 35.5 27.3 34.6 Q25.8 33.7 26.9 32.1 Q28.0 30.5 27.6 29.5 Q27.2 28.5 24.8 28.7 Q22.4 28.9 20.8 29.6 Q19.1 30.2 17.7 29.7 Q16.3 29.2 14.8 30.4 Q13.4 31.5 12.4 31.1 Q11.4 30.7 9.0 33.5 Q6.6 36.4 4.0 38.0 Q1.3 39.6 1.0 41.0 Q0.7 42.3 1.2 44.8 Q1.8 47.4 2.3 48.1 Q2.9 48.8 4.8 49.2 Q6.7 49.7 9.2 48.4 Q11.7 47.1 12.5 47.4 Q13.2 47.6 11.6 51.9 Q10.0 56.2 9.7 61.8 Q9.4 67.3 10.1 69.2 Q10.8 71.2 14.1 74.8 Q17.5 78.4 16.4 81.2 Q15.4 84.0 15.1 87.0 Q14.8 90.0 14.0 90.5 Q13.3 91.0 11.4 90.8 Q9.5 90.6 7.6 91.0 Q5.6 91.5 4.9 92.5 Q4.2 93.5 4.7 94.3 Q5.1 95.2 7.1 95.9 Q9.0 96.6 10.8 96.6 Q12.5 96.6 13.6 97.0 Q14.7 97.5 18.6 96.6 Q22.5 95.7 23.9 94.4 Q25.4 93.1 26.4 90.3 Q27.4 87.5 29.1 85.0 Q30.7 82.5 30.5 80.5 Q30.3 78.5 30.8 78.2 Q31.4 77.8 33.2 78.2 Q35.1 78.5 37.7 78.2 Q40.2 77.8 42.8 80.8 Q45.4 83.9 47.6 84.5 Q49.7 85.1 50.8 85.8 Q51.8 86.5 50.1 88.3 Q48.4 90.1 45.6 90.8 Q42.8 91.4 42.1 92.1 Q41.5 92.7 41.5 93.4 Q41.4 94.1 43.3 95.5 Q45.2 97.0 47.5 97.6 Q49.8 98.2 51.2 98.0 Q52.7 97.7 55.3 97.9 Q57.9 98.1 59.2 97.5 Q60.6 96.9 61.4 96.1 Q62.2 95.2 63.2 91.8 Q64.3 88.3 65.3 86.3 Q66.3 84.4 66.0 83.3 Q65.8 82.2 65.1 81.6 Q64.4 80.9 60.2 80.1 Q56.1 79.2 56.1 78.6 Q56.1 78.0 57.2 76.8 Q58.4 75.5 59.5 75.3 Q60.6 75.2 67.4 77.8 Q74.2 80.5 80.0 81.0 Q85.8 81.4 90.3 80.4 Q94.8 79.4 96.7 78.2 Q98.6 77.0 100.0 75.5 Q101.4 73.9 102.2 71.8 Q103.0 69.8 102.5 68.3 Q102.0 66.8 101.5 66.9 Q101.1 67.0 99.8 69.3 Q98.6 71.6 97.2 72.2 Q95.7 72.8 95.0 73.8 Q94.2 74.7 93.1 74.8 Q92.0 74.9 91.0 75.5 Q90.0 76.0 88.4 75.7 Q86.8 75.3 85.3 75.8 Q83.8 76.2 83.2 75.3 Q82.6 74.4 81.1 74.3 Q79.6 74.3 78.9 73.3 Q78.3 72.3 76.9 72.0 Q75.6 71.8 75.6 70.4 Q75.6 69.1 74.0 68.2 Q72.4 67.4 72.6 66.2 Q72.8 65.0 71.1 64.2 Q69.4 63.5 69.5 62.4 Q69.5 61.3 67.5 60.8 Q65.4 60.2 65.0 58.9 Q64.6 57.5 63.6 57.0 Q62.7 56.5 63.0 56.0 Q63.2 55.5 64.8 55.0 Q66.4 54.5 70.7 54.6 Q75.0 54.8 75.2 54.5 Q75.5 54.3 74.2 51.2 Q72.9 48.2 72.4 44.3 Q71.9 40.4 72.1 36.5 Q72.3 32.6 73.8 29.4 Q75.3 26.1 73.8 24.6 Q72.3 23.2 70.8 20.6 Q69.3 18.1 68.2 13.0Z'
const WING_CUT = 44 // altura (no desenho) onde a asa se junta ao corpo

export function Dragon({ className = 'wd-dragon' }) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  return (
    <svg className={className} viewBox="0 0 104 100" aria-hidden="true">
      <defs>
        <clipPath id={`${id}w`}>
          <rect x="33" y="0" width="80" height={WING_CUT + 1.5} />
        </clipPath>
        <clipPath id={`${id}b`}>
          <path d={`M0 0H33V${WING_CUT}H110V110H0Z`} />
        </clipPath>
      </defs>
      <g className="wd-body">
        <path d={DRAGON_PATH} clipPath={`url(#${id}b)`} />
        <g className="wd-wing">
          <path d={DRAGON_PATH} clipPath={`url(#${id}w)`} />
        </g>
      </g>
    </svg>
  )
}

/** "~12 min" (sem segundos: o monitor lê o jogo a cada ~30 s) */
const approx = (ms) => `~${Math.max(1, Math.round(ms / 60_000))}\u00a0min` // sem quebrar "36 / min"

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
  if (w.phase === 'counting' || w.phase === 'paused') return t('{r} está vulnerando a muralha de {h}', { r, h: cap(w.home) }) + ' · ' + wallLabel(w, now)
  if (w.phase === 'open') return t('Muralha de {h} vulnerável para {r}', { h: cap(w.home), r }) + ' · ' + wallLabel(w, now)
  return t('Muralha de {h} capturada por {r}', { h: cap(w.home), r }) + ' · ' + wallLabel(w, now)
}

const shortTime = (w, now) => {
  if (w.phase === 'paused') return '⏸'
  if (w.endsAt == null) return ''
  const left = w.endsAt - now
  return left > 0 ? approx(left) : ''
}

/** No mapa: só o dragão do reino atacante e os minutos, ao lado do brasão da muralha */
function WallMarks({ walls, now }) {
  return walls
    .filter((w) => WALL_SPOTS[w.number])
    .map((w) => {
      const [x, y] = WALL_SPOTS[w.number]
      const time = shortTime(w, now)
      return (
        <div
          key={w.number}
          className={`wd wd-${w.phase}`}
          style={{ left: `${x}%`, top: `${y}%`, '--wd-color': REALM_COLOR[cap(w.attacker)] ?? NEUTRAL }}
          title={wallTitle(w, now)}
          role="img"
          aria-label={wallTitle(w, now)}
        >
          {/* voo em volta do brasão: um eixo em cada camada (só transform, funciona também no Safari/iPhone) */}
          <span className="wd-fly-x">
            <span className="wd-fly-y">
              <span className="wd-shadow" />
              <Dragon />
            </span>
          </span>
          {time && <span className="wd-time">{time}</span>}
        </div>
      )
    })
}

function listState(w, now) {
  const r = <b>{cap(w.attacker)}</b>
  const left = w.endsAt != null ? w.endsAt - now : null
  if (w.phase === 'counting') return <>{r} {t('vulnerando')} · {t('abre em {x}', { x: approx(left) })}</>
  if (w.phase === 'paused') return <>{r} {t('vulnerando (pausado)')}</>
  if (w.phase === 'open') return <>{t('Vulnerável para')} {r} · {approx(left)}</>
  return (
    <>
      {t('Capturada por')} {r}
      {left != null && ` · ${left > 0 ? t('volta em {x}', { x: approx(left) }) : t('voltando')}`}
    </>
  )
}

const REALM_OF_WALL = { 4: 'Alsius', 8: 'Ignis', 12: 'Syrtis' }

/** Embaixo do mapa: o que está acontecendo em cada muralha */
function WallList({ walls, now }) {
  if (!walls.length) return null
  return (
    <ul className="wd-list">
      {walls.map((w) => (
        <li key={w.number} className={`wd-${w.phase}`} style={{ '--wd-color': REALM_COLOR[cap(w.attacker)] ?? NEUTRAL }}>
          <Dragon className="wd-list-dragon" />
          <span className="wd-list-wall">
            {t('Muralha de {r}', { r: REALM_OF_WALL[w.number] ?? cap(w.home) })}
          </span>
          <span className="wd-list-state">{listState(w, now)}</span>
        </li>
      ))}
    </ul>
  )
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
    // fortes e eventos da MESMA leitura do monitor: o status da guerra (/api/wz) e os eventos
    // (/api/warlog) chegam em horários diferentes, e misturar os dois deixava a muralha
    // "capturada" por alguns minutos depois de já ter voltado
    const monitorForts = monitor?.status?.forts ?? []
    const forts = monitorForts.length
      ? monitorForts.map((f) => ({ number: f.id, kind: f.type ?? 'fort', home: f.home, owner: f.owner ?? f.home }))
      : (data?.realms ?? []).flatMap((x) => x.forts)
    const tierOf = (r) => balances.find((b) => b.realm === r)?.tier ?? 0
    // só aparece quando a muralha já está vulnerável ou capturada
    return wallTimers(forts, monitor?.status?.eventsLog ?? [], tierOf, tick * 15_000).filter(
      (w) => w.phase === 'open' || w.phase === 'captured',
    )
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
      <WallList walls={walls} now={now} />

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
    </section>
  )
}
