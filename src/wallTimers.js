// Tempo aproximado das Grandes Muralhas (4, 8 e 12), calculado pelos eventos de fortes do monitor.
//
// Regras (reino atacante = quem está com o castelo do reino atacado):
//  - castelo + 1 forte do reino atacado fora das mãos dele (com qualquer inimigo): a muralha vulnera
//    em 15 min (balanço 4: 4 min). O atacante é quem está com o castelo.
//  - castelo + 2 fortes perdidos: 5 min (balanço 4: 1 min)
//  - muralha vulnerável ou capturada: nada conta até ela ficar segura de novo
//  - tomar o outro forte durante a contagem tira 10 min do que falta (balanço 4: 3 min);
//    perder um forte devolve 10 min (balanço 4: 3 min); perder o castelo zera a contagem
//  - vulnerável: fica 30 min aberta para ataque (balanço 3 ou 4: 45 min)
//  - capturada: fica com o atacante 30 min ou até o dono recuperar (balanço 3 ou 4: 45 min)
// O balanço usado é o do reino atacante. Balanços 0 e 2 seguem a regra base.
// O monitor lê o jogo a cada ~30 s, então os tempos são aproximados.

const MIN = 60_000
const READ_SLACK = MIN // o monitor lê o jogo a cada ~30 s

export function wallRules(tier) {
  if (tier === 4) return { one: 4 * MIN, two: 1 * MIN, open: 45 * MIN, hold: 45 * MIN }
  if (tier === 3) return { one: 15 * MIN, two: 5 * MIN, open: 45 * MIN, hold: 45 * MIN }
  return { one: 15 * MIN, two: 5 * MIN, open: 30 * MIN, hold: 30 * MIN }
}

const low = (s) => String(s ?? '').toLowerCase()
// O site oficial mostra as mudanças com atraso: só atualiza a cada ~2 min e a mudança aparece depois
// de acontecer no jogo. Comparado com o tempo mostrado no jogo (Syrtis, 18/12), o atraso foi de ~3 min.
const REPORT_DELAY = 3 * MIN
const eventTime = (e, delay) => {
  const t = Date.parse(e.sourceUpdatedAt ?? '') || Date.parse(e.at ?? '') || (e.date ?? 0) * 1000
  return t ? t - delay : 0
}

/**
 * @param forts   lista atual [{ number, kind: 'castle'|'fort'|'wall', home, owner }] (nomes de reino em qualquer caixa)
 * @param events  eventsLog do monitor (qualquer ordem)
 * @param tierOf  (realm em minúsculas) => balanço atual do reino (0, 2, 3 ou 4)
 * @param now     ms
 * @param delay   atraso estimado do site oficial (padrão ~3 min)
 * @returns [{ number, home, phase, attacker, endsAt }]
 *   phase: 'counting' (vulnerando), 'paused' (castelo sem forte), 'open' (vulnerável), 'captured'
 *   endsAt: quando a fase termina (null se não dá para saber)
 */
export function wallTimers(forts, events, tierOf, now, { delay = REPORT_DELAY } = {}) {
  const info = new Map(forts.map((f) => [f.number, { kind: f.kind, home: low(f.home) }]))
  const walls = forts.filter((f) => f.kind === 'wall')
  if (!walls.length) return []

  // eventos de fortes conhecidos, do mais antigo para o mais novo
  const evs = (events ?? [])
    .filter((e) => e?.type === 'fort' && info.has(e.fortId))
    .map((e) => ({ id: e.fortId, owner: low(e.owner), prev: low(e.previousOwner), at: eventTime(e, delay) }))
    .filter((e) => e.at > 0 && e.owner)
    .sort((a, b) => a.at - b.at)

  // dono de cada forte antes do primeiro evento: desfaz os eventos a partir do estado atual
  const initial = new Map(forts.map((f) => [f.number, low(f.owner)]))
  for (let i = evs.length - 1; i >= 0; i--) if (evs[i].prev) initial.set(evs[i].id, evs[i].prev)

  const result = []
  for (const wall of walls) {
    const home = low(wall.home)
    const owner = new Map(initial) // cada muralha reproduz a história do começo
    const castle = forts.find((f) => low(f.home) === home && f.kind === 'castle')?.number
    const own = forts.filter((f) => low(f.home) === home && f.kind === 'fort').map((f) => f.number)
    const mine = new Set([castle, ...own, wall.number])

    // quem está pressionando: dono do castelo (se não for o dono da casa) e quantos fortes ele tem
    const pressure = () => {
      const attacker = owner.get(castle)
      if (!attacker || attacker === home) return null
      // fortes do reino atacado que estão fora das mãos dele (com qualquer inimigo) contam para quem tem o castelo
      return { attacker, n: own.filter((id) => owner.get(id) !== home).length }
    }
    const rules = (realm) => wallRules(tierOf(realm))
    const needFor = (p) => (p.n >= 2 ? rules(p.attacker).two : rules(p.attacker).one)

    // estado da muralha: idle | counting { attacker, n, left, since } | open { attacker, until } | captured { attacker, until }
    let st = { phase: 'idle' }
    // situação já em andamento antes do primeiro evento: não dá para saber o tempo
    if (owner.get(wall.number) !== home) st = { phase: 'captured', attacker: owner.get(wall.number), until: null }
    else if (pressure()) st = { phase: 'unknown' }

    const begin = (t) => {
      const p = pressure()
      if (!p) return { phase: 'idle' }
      if (p.n === 0) return { phase: 'paused', attacker: p.attacker, n: 0, left: rules(p.attacker).one, since: t }
      return { phase: 'counting', attacker: p.attacker, n: p.n, left: needFor(p), since: t }
    }

    // avança o relógio até t (contagem chega a zero → vulnerável; vulnerável acaba → recomeça)
    const advance = (t) => {
      for (let guard = 0; guard < 500; guard++) {
        if (st.phase === 'counting' && st.since + st.left <= t) {
          const at = st.since + st.left
          st = { phase: 'open', attacker: st.attacker, until: at + rules(st.attacker).open }
          continue
        }
        if (st.phase === 'open' && st.until <= t) {
          const at = st.until
          st = begin(at)
          continue
        }
        break
      }
    }

    let i = 0
    while (i < evs.length) {
      const t = evs[i].at
      advance(t)
      const before = st.phase === 'counting' || st.phase === 'paused' ? pressure() : null
      let wallEvent = null
      let touched = false
      for (; i < evs.length && evs[i].at === t; i++) {
        const e = evs[i]
        owner.set(e.id, e.owner)
        if (mine.has(e.id)) touched = true
        if (e.id === wall.number) wallEvent = e
      }
      if (!touched) continue

      if (wallEvent) {
        if (wallEvent.owner !== home) st = { phase: 'captured', attacker: wallEvent.owner, until: t + rules(wallEvent.owner).hold }
        else st = begin(t)
        continue
      }
      if (st.phase === 'captured' || st.phase === 'open') continue

      const p = pressure()
      if (st.phase === 'unknown') {
        if (!p) st = { phase: 'idle' }
        continue
      }
      if (st.phase === 'idle') {
        st = begin(t)
        continue
      }
      // contagem em andamento (ou pausada)
      if (!p || p.attacker !== st.attacker) {
        // perderam o castelo: zera. Se faltava menos que a folga da leitura (~30 s, até 1 min),
        // o mais provável é que a muralha já tenha vulnerado antes da leitura mostrar a perda.
        const leftNow = st.phase === 'counting' ? st.since + st.left - t : Infinity
        if (leftNow <= READ_SLACK) {
          const opened = st.since + st.left
          st = { phase: 'open', attacker: st.attacker, until: opened + rules(st.attacker).open }
        } else st = begin(t) // talvez outro reino comece do zero
        continue
      }
      const left = st.phase === 'counting' ? st.left - (t - st.since) : st.left
      const step = rules(p.attacker).one - rules(p.attacker).two
      let next = left
      if (before && p.n > before.n && before.n >= 1) next -= step * Math.min(p.n - before.n, 1)
      if (before && p.n < before.n && p.n >= 1) next += step * Math.min(before.n - p.n, 1)
      if (p.n === 0) st = { phase: 'paused', attacker: p.attacker, n: 0, left: next, since: t }
      else if (before?.n === 0) st = { phase: 'counting', attacker: p.attacker, n: p.n, left: p.n >= 2 ? Math.min(next, needFor(p)) : next, since: t }
      else st = { phase: 'counting', attacker: p.attacker, n: p.n, left: Math.max(0, next), since: t }
    }
    advance(now)

    // confere com o estado atual do jogo
    const capturedNow = low(wall.owner) !== home
    if (capturedNow && st.phase !== 'captured') st = { phase: 'captured', attacker: low(wall.owner), until: null }
    if (!capturedNow && st.phase === 'captured') st = begin(now)

    if (st.phase === 'idle' || st.phase === 'unknown') continue
    const endsAt =
      st.phase === 'counting' ? st.since + st.left : st.phase === 'paused' ? null : (st.until ?? null)
    result.push({
      number: wall.number,
      home,
      phase: st.phase,
      attacker: st.attacker,
      endsAt,
      left: st.phase === 'paused' ? st.left : null,
    })
  }
  return result
}
