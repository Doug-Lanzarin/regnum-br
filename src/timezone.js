// Fuso do navegador. Todos os horários do jogo ficam guardados em UTC (BZ, Xymerald, épicos)
// e são mostrados no fuso de quem está vendo, com a sigla do fuso ao lado.
import { LOCALE } from './i18n.js'

export const LOCAL_TZ = (() => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
})()

const abbrFmt = new Intl.DateTimeFormat(LOCALE, { timeZoneName: 'short' })

/** Sigla do fuso do navegador naquele instante: "BRT", "GMT+1", "UTC"... (muda com o horário de verão) */
export function tzAbbr(ms = Date.now()) {
  const part = abbrFmt.formatToParts(new Date(ms)).find((p) => p.type === 'timeZoneName')
  return part?.value ?? LOCAL_TZ
}

const utcFmt = new Intl.DateTimeFormat(LOCALE, {
  timeZone: 'UTC',
  weekday: 'short',
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

/** "Sáb 19/12 12:00 UTC" — usado nas dicas (title) para conferir com o horário do jogo */
export function formatUtc(ms) {
  const s = utcFmt.format(new Date(ms)).replace(/[.,]/g, '')
  return `${s.charAt(0).toUpperCase() + s.slice(1)} UTC`
}
