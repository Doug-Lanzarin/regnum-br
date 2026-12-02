// Horários das Battlezones (Team Deathmatch) do Regnum, em UTC, conforme o calendário do jogo.
// Índice = dia da semana UTC (0 = domingo). Cada janela é [hora inicial, hora final).
export const BZ_SCHEDULE_UTC = [
  [[13, 16], [18, 21]], // dom
  [[3, 6], [13, 16], [20, 23]], // seg
  [[13, 16], [18, 21]], // ter
  [[13, 16], [20, 23]], // qua
  [[3, 6], [13, 16], [18, 21]], // qui
  [[13, 17], [20, 23]], // sex
  [[3, 6], [13, 16], [20, 23]], // sáb
]

const HOUR = 3_600_000
const DAY = 24 * HOUR

/** Janelas de BZ (início/fim em ms) de ontem até daqui a 8 dias, em ordem */
function windowsAround(now) {
  const day0 = Math.floor(now / DAY) * DAY - DAY
  const out = []
  for (let d = 0; d < 9; d++) {
    const base = day0 + d * DAY
    for (const [a, b] of BZ_SCHEDULE_UTC[new Date(base).getUTCDay()]) {
      out.push({ start: base + a * HOUR, end: base + b * HOUR })
    }
  }
  return out
}

/** Situação da BZ agora: ativa (com o fim) ou fechada (com a próxima abertura) */
export function bzStatus(now) {
  const list = windowsAround(now)
  const current = list.find((w) => w.start <= now && now < w.end) ?? null
  const next = list.find((w) => w.start > now) ?? null
  return { active: Boolean(current), current, next }
}

/** Janelas que caem no dia (no fuso indicado) do instante `now` */
export function bzWindowsOfDay(now, timeZone = 'America/Sao_Paulo') {
  const key = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms))
  const today = key(now)
  return windowsAround(now).filter((w) => key(w.start) === today)
}

/** Próximos 7 dias (a partir de hoje no fuso indicado), cada um com suas janelas */
export function bzWeek(now, timeZone = 'America/Sao_Paulo') {
  const key = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms))
  const days = new Map()
  for (const w of windowsAround(now)) {
    const k = key(w.start)
    if (k < key(now)) continue
    if (!days.has(k)) days.set(k, [])
    days.get(k).push(w)
  }
  return [...days.entries()].slice(0, 7).map(([day, windows]) => ({ day, windows }))
}
