// Planos de ação para um reino (painel do admin), a partir do que o site já tem:
// totais do monitor (stats), atividade por hora (7 dias), histórico de fortes, desejos e balanço.
//
// Regra do desejo de moedas WM (informada pelo dono do site):
//  - só volta 7 dias depois do último WM (mesmo dia da semana e horário) E
//  - precisa de pelo menos 1 outro desejo do reino entre um WM e o próximo.
//  Invadir 2+ vezes antes dos 7 dias não adianta; passou dos 7 dias sem desejo intermediário,
//  o próximo desejo é o intermediário e só o seguinte pode ser WM.

import { computeBalance, mergeWishes, SEED_WISHES, BALANCE_REALMS } from './balance.js'
import { wallRules } from './wallTimers.js'

const MIN = 60_000
const H = 60 * MIN
const D = 24 * H
const WEEK = 7 * D
const BRT = -3 * H // Brasília (sem horário de verão)
const SAME_WISH = 30 * MIN
const WINDOW_H = 3 // janelas de 3 h
const IDX = { alsius: 0, ignis: 1, syrtis: 2 }
const NAME = { alsius: 'Alsius', ignis: 'Ignis', syrtis: 'Syrtis' }

// Último desejo WM de Syrtis informado pelo dono (20/12 03:18 em Brasília); o painel pode trocar
export const DEFAULT_WM = { syrtis: Date.parse('2026-12-20T06:18:14.939Z') }

const brtHour = (ms) => new Date(ms + BRT).getUTCHours()
const brtMidnight = (ms) => {
  const d = new Date(ms + BRT)
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - BRT
}
const sum = (a) => a.reduce((s, v) => s + v, 0)
const median = (a) => {
  if (!a.length) return null
  const s = [...a].sort((x, y) => x - y)
  return s[Math.floor(s.length / 2)]
}

/** atividade por hora UTC (monitor) -> por hora de Brasília */
function toBrt(arr) {
  const out = Array(24).fill(0)
  ;(arr ?? []).forEach((v, h) => (out[(h + 21) % 24] += v || 0))
  return out
}
const win = (arr, h) => {
  let s = 0
  for (let i = 0; i < WINDOW_H; i++) s += arr[(h + i) % 24]
  return s / WINDOW_H
}

/** situação do desejo WM */
export function wmStatus(wishes, realm, lastWm, now) {
  const release = lastWm + WEEK
  const after = wishes.filter((w) => w.realm === realm && w.at > lastWm + SAME_WISH).sort((a, b) => a.at - b.at)
  const between = after.filter((w) => w.at < release)
  // depois da liberação, o primeiro desejo pode ser WM só se já houve 1 intermediário
  const filled = after.length >= 1
  let state
  if (filled && now >= release) state = 'ready'
  else if (filled) state = 'waiting'
  else if (now >= release) state = 'need-filler-late'
  else state = 'need-filler'
  return { lastWm, release, wishesAfter: after.map((w) => w.at), betweenCount: between.length, filled, state }
}

/** pontuação de balanço de um plano: horas com balanço do reino acima dos inimigos */
function balanceScore(wishes, realm, from, to) {
  let s = 0
  let high = 0
  let adv = 0
  for (let t = from; t < to; t += 2 * H) {
    const b = computeBalance(wishes, t)
    const mine = b.find((x) => x.realm === realm).tier
    const enemy = b.filter((x) => x.realm !== realm).map((x) => x.tier)
    // o inimigo mais forte é o que mais pesa: balanço alto do inimigo é ruim para nós
    const strongest = Math.max(...enemy)
    s += mine - (0.7 * strongest + 0.3 * (sum(enemy) / enemy.length))
    if (mine >= 3) high += 2
    if (mine >= strongest) adv += 2
  }
  return { score: s, highHours: high, advHours: adv }
}

/**
 * @param warlog  { status, stats, wishes } salvo pelo /api/warlog
 * @param hist    { since, f: [[seg, fortId, dono, anterior, inv]] } de /api/warlog?hist
 * @param realm   reino do dono do painel ('syrtis')
 * @param lastWm  ms do último desejo WM do reino
 */
export function buildStrategy({ warlog, hist, hours30, realm = 'syrtis', lastWm, now = Date.now() }) {
  const status = warlog?.status ?? {}
  const stats = warlog?.stats ?? {}
  const enemies = BALANCE_REALMS.filter((r) => r !== realm)
  const wishes = mergeWishes(warlog?.wishes ?? [], SEED_WISHES)
  lastWm = lastWm ?? DEFAULT_WM[realm] ?? wishes.find((w) => w.realm === realm)?.at ?? now - WEEK
  const wm = wmStatus(wishes, realm, lastWm, now)

  // ----- perfil por hora (Brasília): média dos retratos diários de 7 dias guardados (até 30 dias) -----
  const snaps = Object.entries(hours30?.days ?? {})
    .filter(([day]) => Date.parse(day) >= now - 30 * D)
    .map(([, v]) => v)
  const profileOf = (key, r) => {
    const list = [stats.byHourUtc7d?.[key]?.[r], ...snaps.map((x) => x?.[key]?.[r])].filter(Array.isArray)
    const out = Array(24).fill(0)
    for (const a of list) toBrt(a).forEach((v, h) => (out[h] += v / list.length))
    return out
  }
  const snapDays = Object.keys(hours30?.days ?? {}).map(Date.parse).filter((t) => t >= now - 30 * D)
  const profileDays = snapDays.length ? Math.min(30, Math.round((now - Math.min(...snapDays)) / D) + 7) : 7
  const act = Object.fromEntries(BALANCE_REALMS.map((r) => [r, profileOf('activity', r)]))
  const inv = profileOf('invasions', realm)
  const maxAct = Math.max(1, ...Object.values(act).flat().map((v) => v))
  const forts0 = status.forts ?? []
  const homeOf = new Map(forts0.map((f) => [f.id, f.home]))
  const rows0 = hist?.f ?? []
  const histDays0 = hist?.since ? (now - hist.since * 1000) / D : 0

  // ameaça: em que horário cada inimigo costuma invadir / tomar fortes de casa de Syrtis
  const threat = {}
  for (const e of enemies) {
    const arr = profileOf('invasions', e).map((v) => v * 3)
    const gems = profileOf('gemsStolen', e)
    gems.forEach((v, h) => (arr[h] += v))
    for (const r of rows0) if (r[2] === IDX[e] && r[3] === IDX[realm] && homeOf.get(r[1]) === realm) arr[brtHour(r[0] * 1000)] += 1
    threat[e] = arr
  }
  const maxThreat = Math.max(1, ...enemies.flatMap((e) => threat[e]))
  const threatN = Object.fromEntries(enemies.map((e) => [e, threat[e].map((v) => v / maxThreat)]))

  // dia da semana x hora (histórico de fortes dos últimos 30 dias): quem conquista o quê e quando
  const cut30 = now / 1000 - 30 * 86400
  const wdh = BALANCE_REALMS.map(() => Array.from({ length: 7 }, () => Array(24).fill(0)))
  for (const r of rows0) {
    if (r[0] < cut30) continue
    const t = r[0] * 1000
    wdh[r[2]][new Date(t + BRT).getUTCDay()][brtHour(t)] += r[4] ? 3 : 1 // invasão vale mais
  }
  const histDays30 = Math.min(30, histDays0)
  const weekW = histDays30 >= 7 ? Math.min(1, histDays30 / 30) * 0.45 : 0 // peso cresce até 30 dias
  const wdWin = (r, wd, h) => {
    let s2 = 0
    for (let i = 0; i < WINDOW_H; i++) {
      const hh = h + i
      s2 += wdh[IDX[r]][(wd + Math.floor(hh / 24)) % 7][hh % 24]
    }
    return s2
  }
  const maxWdh = Math.max(1, ...wdh.flat(2))
  // vantagem de Syrtis por dia da semana e hora (para o gráfico): conquistas de Syrtis - média dos inimigos
  const weekAdv = Array.from({ length: 7 }, (_, wd) =>
    Array.from({ length: 24 }, (_, h) => (wdh[IDX[realm]][wd][h] - (wdh[IDX[enemies[0]]][wd][h] + wdh[IDX[enemies[1]]][wd][h]) / 2) / maxWdh),
  )
  const weekFit = (target, wd, h) => {
    if (!weekW) return 0
    const other = enemies.find((e) => e !== target)
    return (weekW * (wdWin(realm, wd, h) - wdWin(target, wd, h) - 0.5 * wdWin(other, wd, h))) / (maxWdh * WINDOW_H)
  }

  // oportunidade por hora para cada alvo: Syrtis ativo, alvo pouco ativo,
  // e o terceiro reino sem costume de atacar Syrtis nesse horário (risco de contra-ataque)
  const hourFit = (target, h) => {
    const other = enemies.find((e) => e !== target)
    const mine = win(act[realm], h) / maxAct
    const them = (win(act[target], h) + 0.5 * win(act[other], h)) / maxAct
    const past = win(inv, h) > 0 ? 0.15 : 0
    const counter = win(threatN[other], h) * 0.35
    return mine - them + past - counter
  }

  // ----- gemas: para desejar, Syrtis precisa das 6 (as 2 dele + 2 de cada inimigo) -----
  const gemsHave = Object.fromEntries(
    enemies.map((e) => [e, (status.gems ?? []).filter((g) => g.holder === realm && g.realm === e).length]),
  )
  const missingNow = enemies.filter((e) => gemsHave[e] < 2)

  // "noite" de jogo: de 12:00 a 12:00 (Brasília), para as invasões da madrugada ficarem juntas
  const sessionStart = (ms) => brtMidnight(ms + 12 * H) - 12 * H
  // melhores janelas de UM alvo em cada noite
  const dayWindows = (target, from, to, ws) => {
    const out = []
    for (let day = sessionStart(from); day < to; day += D) {
      const cands = []
      for (let k = 0; k < 24; k++) {
        const start = day + k * H
        const h = brtHour(start)
        if (start < from || start >= to) continue
        const b = computeBalance(ws, start)
        const tierOf = (r) => b.find((x) => x.realm === r).tier
        const fit = hourFit(target, h) + weekFit(target, new Date(start + BRT).getUTCDay(), h)
        const score = fit + tierOf(realm) * 0.12 - tierOf(target) * 0.12
        cands.push({ start, end: start + WINDOW_H * H, target, score, fit, myTier: tierOf(realm), targetTier: tierOf(target), h })
      }
      if (cands.length) out.push({ day, cands: cands.sort((x, y) => y.score - x.score) })
    }
    return out
  }

  // um "passo" = as invasões de um dia (uma por reino que falta, em horários que não se sobrepõem) + o desejo
  const WISH_AFTER = 2 * H // o desejo sai ~2 h depois do começo da última invasão
  const steps = (from, to, ws, targets) => {
    if (!targets.length) return [{ start: from, end: from, wishAt: from, invasions: [], score: 0.5 }]
    const per = Object.fromEntries(targets.map((t) => [t, new Map(dayWindows(t, from, to, ws).map((d) => [d.day, d.cands]))]))
    const days = [...per[targets[0]].keys()].filter((d) => targets.every((t) => per[t].has(d)))
    const out = []
    for (const day of days) {
      const order = [...targets].sort((x, y) => per[y].get(day)[0].score - per[x].get(day)[0].score)
      const invasions = []
      for (const t of order) {
        // horário sem sobrepor e perto da outra invasão (gema roubada pode ser recuperada se demorar)
        const cands = per[t].get(day)
          .filter((c) => invasions.every((o) => Math.abs(o.start - c.start) >= WINDOW_H * H))
          .map((c) => ({ c, v: c.score - invasions.reduce((acc, o) => acc + Math.max(0, Math.abs(o.start - c.start) / H - WINDOW_H) * 0.04, 0) }))
          .sort((x, y) => y.v - x.v)
        if (cands[0]) invasions.push(cands[0].c)
      }
      if (invasions.length < targets.length) continue
      invasions.sort((x, y) => x.start - y.start)
      const wishAt = invasions[invasions.length - 1].start + WISH_AFTER
      if (wishAt > to + WISH_AFTER) continue
      out.push({ start: invasions[0].start, end: invasions[invasions.length - 1].end, wishAt, invasions, score: sum(invasions.map((i) => i.score)) / invasions.length })
    }
    return out.sort((x, y) => y.score - x.score)
  }

  // ----- plano do desejo WM -----
  const horizon = Math.max(now, wm.release) + 10 * D
  const baseline = balanceScore(wishes, realm, now, horizon)
  const plan = { baseline, gemsHave, missingNow }
  if (wm.state === 'need-filler' || wm.state === 'need-filler-late') {
    // o desejo normal precisa sair antes da liberação do WM (com folga)
    const fillerTo = wm.state === 'need-filler' ? wm.release - H - WISH_AFTER : now + 7 * D
    const fillerCands = steps(now + H, fillerTo, wishes, missingNow).slice(0, 8)
    const scored = []
    let best = null
    for (const f of fillerCands) {
      const withFiller = mergeWishes(wishes, [{ realm, at: f.wishAt }])
      // depois de um desejo as gemas voltam aos reinos: o WM precisa invadir os dois de novo
      const wmFrom = Math.max(wm.release, f.wishAt + H)
      const wmStep = steps(wmFrom, wmFrom + 3 * D, withFiller, enemies)[0]
      if (!wmStep) continue
      const all = mergeWishes(withFiller, [{ realm, at: wmStep.wishAt }])
      const bal = balanceScore(all, realm, now, horizon)
      const delayDays = (wmStep.start - wm.release) / D
      const total = bal.score / 24 + f.score * 3 + wmStep.score * 3 - delayDays * 1.5
      const opt = { total, filler: f, wm: wmStep, balance: bal, wishes: all }
      scored.push(opt)
      if (!best || total > best.total) best = opt
    }
    plan.best = best
    plan.fillerOptions = scored
      .filter((o) => o !== best)
      .sort((a, b) => b.total - a.total)
      .slice(0, 3)
      .map((o) => ({ filler: o.filler, wm: o.wm, advHours: o.balance.advHours }))
  } else {
    const wmFrom = Math.max(now + H, wm.release)
    // se o desejo normal já foi feito, o WM usa as gemas que faltam agora
    const wmStep = steps(wmFrom, wmFrom + 3 * D, wishes, missingNow)[0]
    if (wmStep) {
      const all = mergeWishes(wishes, [{ realm, at: wmStep.wishAt }])
      plan.best = { filler: null, wm: wmStep, balance: balanceScore(all, realm, now, horizon), wishes: all }
    }
  }

  // melhor dia para cada reino (gráfico): do agora até 1 dia depois do WM planejado
  const rankTo = Math.max(now + 3 * D, (plan.best?.wm?.end ?? wm.release) + D)
  plan.dayRank = {
    from: sessionStart(now),
    to: rankTo,
    targets: Object.fromEntries(
      enemies.map((e) => [e, dayWindows(e, now + H, rankTo, plan.best?.wishes ?? wishes).map((d) => {
        const w = d.cands[0]
        return { day: d.day, start: w.start, h: w.h, score: w.score, myTier: w.myTier, targetTier: w.targetTier }
      })]),
    ),
  }

  // linha do tempo do balanço (viradas às 21:00 de Brasília), sem plano x com plano
  const flips = []
  for (let i = 0; i <= 10; i++) flips.push(Math.floor(now / D) * D + i * D + MIN)
  flips[0] = now
  const tiers = (ws, t) => Object.fromEntries(computeBalance(ws, t).map((b) => [b.realm, b.tier]))
  plan.timeline = flips.map((t) => ({ at: t, base: tiers(wishes, t), plan: plan.best ? tiers(plan.best.wishes, t) : null }))
  // faixa de balanço a cada 6 h (para o gráfico da linha do tempo)
  const stripFrom = now - D
  const stripStep = 6 * H
  const stripN = Math.ceil((Math.max(horizon, (plan.best?.wm?.end ?? now) + 2 * D) - stripFrom) / stripStep)
  const strip = { from: stripFrom, step: stripStep, n: stripN, base: {}, plan: {} }
  for (const r of BALANCE_REALMS) {
    strip.base[r] = []
    strip.plan[r] = []
  }
  for (let i = 0; i < stripN; i++) {
    const t = stripFrom + i * stripStep + stripStep / 2
    const b0 = tiers(wishes, t)
    const b1 = plan.best ? tiers(plan.best.wishes, t) : b0
    for (const r of BALANCE_REALMS) {
      strip.base[r].push(b0[r])
      strip.plan[r].push(b1[r])
    }
  }
  plan.strip = strip
  delete plan.best?.wishes

  // ----- guerra de fortes -----
  const rows = hist?.f ?? []
  const me = IDX[realm]
  const forts = status.forts ?? []
  const fortStats = new Map()
  const byFort = new Map()
  for (const r of rows) {
    if (!byFort.has(r[1])) byFort.set(r[1], [])
    byFort.get(r[1]).push(r)
  }
  const net = Array(24).fill(0)
  const caps = Array(24).fill(0)
  for (const [id, list] of byFort) {
    list.sort((a, b) => a[0] - b[0])
    const s = { caps: 0, losses: 0, holds: [], takenFromUs: 0 }
    list.forEach((r, i) => {
      const h = brtHour(r[0] * 1000)
      if (r[2] === me) {
        s.caps++
        net[h]++
        caps[h]++
        const next = list[i + 1]
        s.holds.push(((next ? next[0] * 1000 : now) - r[0] * 1000) / MIN)
      }
      if (r[3] === me) {
        s.losses++
        net[h]--
      }
    })
    fortStats.set(id, s)
  }
  const histDays = hist?.since ? (now - hist.since * 1000) / D : 0
  const enoughHist = histDays >= 3 && sum(caps) >= 20

  const hourRank = Array.from({ length: 24 }, (_, h) => ({
    h,
    advantage: win(act[realm], h) / Math.max(1, win(act[enemies[0]], h) + win(act[enemies[1]], h)),
    net: win(net, h) * WINDOW_H,
    caps: win(caps, h) * WINDOW_H,
  }))
  const fortHours = [...hourRank]
    .sort((a, b) => (enoughHist ? b.net - a.net || b.advantage - a.advantage : b.advantage - a.advantage))
    .reduce((acc, w) => (acc.length < 3 && acc.every((o) => Math.min(Math.abs(o.h - w.h), 24 - Math.abs(o.h - w.h)) >= 3) ? [...acc, w] : acc), [])

  const myTier = computeBalance(wishes, now).find((b) => b.realm === realm).tier
  const ownerAct = (r, h) => win(act[r] ?? Array(24).fill(0), h) / maxAct
  const bestH = fortHours[0]?.h ?? 0
  const targets = forts
    .filter((f) => (f.type === 'fort' || f.type === 'castle') && f.owner !== realm)
    .map((f) => {
      const s = fortStats.get(f.id) ?? { caps: 0, losses: 0, holds: [] }
      const hold = median(s.holds)
      const ownHome = f.home === realm
      const wallRoute = f.home !== realm // forte/castelo inimigo: conta para vulnerar a muralha dele
      let score = 0
      const why = []
      if (ownHome) {
        score += 3
        why.push('é seu: recuperar protege a sua muralha')
      }
      if (hold !== null) {
        score += Math.min(2, hold / 90)
        why.push(`Syrtis segura em média ~${Math.round(hold)} min (${s.caps} tomadas)`)
      }
      if (s.caps + s.losses > 0 && s.losses > s.caps) {
        score -= 0.5
        why.push(`você perdeu mais do que tomou (${s.losses}×${s.caps})`)
      }
      score += (1 - ownerAct(f.owner, bestH)) * 1.5
      why.push(`${NAME[f.owner]} costuma estar ${ownerAct(f.owner, bestH) < 0.45 ? 'pouco ativo' : 'ativo'} às ${String(bestH).padStart(2, '0')}h`)
      if (f.type === 'castle' && !ownHome) {
        score += 1
        why.push('castelo: sem ele não dá para vulnerar a muralha')
      }
      return { id: f.id, name: f.name, type: f.type, home: f.home, owner: f.owner, score, why, wallRoute }
    })
    .sort((a, b) => b.score - a.score)

  // caminhos para vulnerar as muralhas inimigas (castelo + fortes do reino atacado)
  const rules = wallRules(myTier)
  const walls = enemies.map((e) => {
    const castle = forts.find((f) => f.home === e && f.type === 'castle')
    const efs = forts.filter((f) => f.home === e && f.type === 'fort')
    const out = efs.filter((f) => f.owner !== e).length
    return {
      realm: e,
      castle: castle ? { name: castle.name, owner: castle.owner } : null,
      forts: efs.map((f) => ({ name: f.name, owner: f.owner })),
      haveCastle: castle?.owner === realm,
      fortsOut: out,
      minutes: { one: rules.one / MIN, two: rules.two / MIN, open: rules.open / MIN },
    }
  })
  // ameaça à nossa muralha
  const myCastle = forts.find((f) => f.home === realm && f.type === 'castle')
  const myLost = forts.filter((f) => f.home === realm && f.type === 'fort' && f.owner !== realm)
  const wallThreat = {
    castleOwner: myCastle?.owner ?? realm,
    lost: myLost.map((f) => ({ name: f.name, owner: f.owner })),
    level: myCastle && myCastle.owner !== realm ? (myLost.length ? 'alta' : 'média') : myLost.length ? 'baixa' : 'nenhuma',
  }

  // ----- leitura rápida dos números (24 h / 7 d) -----
  const p7 = stats.periods?.['7d'] ?? {}
  const insights = []
  const conq = BALANCE_REALMS.map((r) => ({ r, v: (p7[r]?.forts?.captured ?? 0) + (p7[r]?.forts?.recovered ?? 0) })).sort((a, b) => b.v - a.v)
  if (conq[0]?.v) insights.push(`Em 7 dias quem mais conquistou fortes foi ${NAME[conq[0].r]} (${conq[0].v}); ${NAME[realm]} fez ${conq.find((c) => c.r === realm)?.v ?? 0}.`)
  const invadedBy = p7[realm]?.invasions?.invaded
  if (invadedBy?.count) insights.push(`${NAME[realm]} foi invadido ${invadedBy.count}× em 7 dias (última por ${NAME[invadedBy.last?.by] ?? '?'}).`)
  const mostLost = p7[realm]?.forts?.mostCaptured
  if (mostLost?.name) insights.push(`Forte mais tomado por ${NAME[realm]} em 7 dias: ${mostLost.name} (${mostLost.count}×).`)
  const quiet = [...hourRank].sort((a, b) => sum(BALANCE_REALMS.map((r) => win(act[r], a.h))) - sum(BALANCE_REALMS.map((r) => win(act[r], b.h))))[0]
  if (quiet) insights.push(`Horário mais calmo do servidor: ${String(quiet.h).padStart(2, '0')}h–${String((quiet.h + 3) % 24).padStart(2, '0')}h.`)
  const gems = status.summary ?? {}
  for (const e of enemies) {
    const g = gems[e]
    if (g && g.ownGemsAtHome < 2) insights.push(`${NAME[e]} está sem ${2 - g.ownGemsAtHome} gema(s) própria(s) em casa — reino enfraquecido para invasão.`)
  }

  const hours = {
    act: Object.fromEntries(BALANCE_REALMS.map((r) => [r, act[r].map((v) => v / maxAct)])),
    threat: threatN,
    opp: Object.fromEntries(enemies.map((e) => [e, Array.from({ length: 24 }, (_, h) => hourFit(e, h))])),
    week: { ready: weekW > 0, days: histDays30, adv: weekAdv },
    profileDays,
  }

  return {
    realm,
    now,
    hours,
    wm,
    plan,
    balanceNow: computeBalance(wishes, now),
    fortWar: { hours: fortHours, byHistory: enoughHist, histDays, targets: targets.slice(0, 5), walls, threat: wallThreat, myTier },
    insights,
  }
}
