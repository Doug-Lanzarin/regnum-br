// "Balanço" dos reinos (mesmas regras do Regnum Warlords), a partir dos desejos do dragão
// dos últimos 10 dias. Viradas no dia UTC: 00:00 UTC = 21:00 em Brasília.
//  - menos de 2 desejos do próprio reino → 4
//  - exatamente 2 → 3
//  - 3+ e algum inimigo com 5+ desejos próprios → 2
//  - senão → 0
// O nível só SOBE na virada das 21:00; um desejo novo do próprio reino BAIXA na hora.

export const BALANCE_REALMS = ['alsius', 'ignis', 'syrtis']
const DAY_MS = 24 * 60 * 60 * 1000
export const WINDOW_MS = 10 * DAY_MS
const ENEMY_WISH_TRIGGER = 5
const SAME_WISH_MS = 30 * 60 * 1000

// Desejos anteriores ao monitor guardar histórico (horário de Brasília), tirados do Warlords
const brt = (s) => Date.parse(`${s}:00-03:00`)
export const SEED_WISHES = [
  { realm: 'syrtis', at: brt('2026-12-01T03:37') },
  { realm: 'alsius', at: brt('2026-11-29T12:41') },
  { realm: 'alsius', at: brt('2026-11-29T11:03') },
  { realm: 'syrtis', at: brt('2026-11-27T21:17') },
  { realm: 'ignis', at: brt('2026-11-27T03:57') },
  { realm: 'ignis', at: brt('2026-11-25T07:06') },
  { realm: 'syrtis', at: brt('2026-11-24T03:20') },
]

/** Junta listas de desejos {realm, at}; o mesmo desejo visto por fontes diferentes conta 1 vez */
export function mergeWishes(...lists) {
  const out = []
  for (const w of lists.flat()) {
    if (!w || !BALANCE_REALMS.includes(w.realm) || !Number.isFinite(w.at)) continue
    if (out.some((o) => o.realm === w.realm && Math.abs(o.at - w.at) < SAME_WISH_MS)) continue
    out.push({ realm: w.realm, at: w.at })
  }
  return out.sort((a, b) => b.at - a.at)
}

/** Desejos dentro do log de eventos do monitor */
export function wishesFromEvents(events = []) {
  return events
    .filter((e) => e?.type === 'wish')
    .map((e) => ({ realm: String(e.location ?? '').toLowerCase(), at: e.at ? Date.parse(e.at) : (e.date ?? 0) * 1000 }))
}

function tierFor(own, topEnemy) {
  if (own < 2) return 4
  if (own === 2) return 3
  if (topEnemy >= ENEMY_WISH_TRIGGER) return 2
  return 0
}

function pickTop(counts) {
  let best = null
  for (const [realm, count] of counts) if (count > 0 && (!best || count > best.count)) best = { realm, count }
  return best
}

export function computeBalance(wishes, now) {
  const effectiveNow = Math.floor(now / DAY_MS) * DAY_MS
  const cutoff = effectiveNow - WINDOW_MS
  const frozen = new Map(BALANCE_REALMS.map((r) => [r, []]))
  const live = new Map(BALANCE_REALMS.map((r) => [r, []]))
  for (const w of wishes) {
    if (w.at < cutoff || !frozen.has(w.realm)) continue
    if (w.at <= effectiveNow) frozen.get(w.realm).push(w)
    else if (w.at <= now) live.get(w.realm).push(w)
  }
  const nextFlip = (expiresAt) => {
    const b = Math.ceil(expiresAt / DAY_MS) * DAY_MS
    return b > effectiveNow ? b : effectiveNow + DAY_MS
  }

  return BALANCE_REALMS.map((realm) => {
    const own = [...frozen.get(realm), ...live.get(realm)]
    const enemies = BALANCE_REALMS.filter((r) => r !== realm)
    const enemyCounts = new Map(enemies.map((e) => [e, frozen.get(e).length]))
    const topEnemy = pickTop(enemyCounts)
    const tier = tierFor(own.length, topEnemy?.count ?? 0)

    const expiring = [
      ...own.map((w) => ({ at: w.at + WINDOW_MS, kind: 'own' })),
      ...enemies.flatMap((e) => frozen.get(e).map((w) => ({ at: w.at + WINDOW_MS, kind: e }))),
    ].sort((a, b) => a.at - b.at)
    let simOwn = own.length
    const simEnemy = new Map(enemyCounts)
    let nextChange = null
    let nextTier = null
    for (const item of expiring) {
      if (item.kind === 'own') simOwn--
      else simEnemy.set(item.kind, simEnemy.get(item.kind) - 1)
      const t = tierFor(simOwn, pickTop(simEnemy)?.count ?? 0)
      if (t !== tier) {
        nextChange = nextFlip(item.at)
        nextTier = t
        break
      }
    }
    return { realm, tier, wishCount: own.length, topEnemy, nextChange, nextTier, lastWish: own.length ? Math.max(...own.map((w) => w.at)) : null }
  })
}
