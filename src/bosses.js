import { t, LOCALE } from './i18n.js'
import { LOCAL_TZ } from './timezone.js'

// Tempo de respawn de cada chefe: 61 horas
export const RESPAWN_HOURS = 61
export const RESPAWN_MS = RESPAWN_HOURS * 60 * 60 * 1000

// Último spawn de cada chefe em UTC (informados em Brasília, UTC-03:00); o site mostra no fuso do navegador
export const BOSSES = [
  {
    id: 'evendim',
    name: 'Evendim',
    realm: 'Syrtis',
    color: '#6fd67f',
    icon: './bosses/evendim.webp',
    lastSpawn: '2026-11-20T20:58:00Z', // 20/11 17:58 em Brasília
  },
  {
    id: 'thorkul',
    name: 'Thorkul',
    realm: 'Alsius',
    color: '#7cb8f0',
    icon: './bosses/thorkul.webp',
    lastSpawn: '2026-11-20T07:00:00Z', // 20/11 04:00 em Brasília
  },
  {
    id: 'daenrha',
    name: 'Daen Rha',
    realm: 'Ignis',
    color: '#ff8a50',
    icon: './bosses/daen.webp',
    lastSpawn: '2026-11-18T18:12:00Z', // 18/11 15:12 em Brasília
  },
]

/**
 * Calcula o ciclo atual de um chefe.
 * Se já se passaram vários ciclos desde o último registro,
 * projeta os spawns seguintes de 61 em 61 horas.
 */
export function getCycle(lastSpawnMs, now) {
  const elapsed = now - lastSpawnMs
  const cycles = elapsed > 0 ? Math.floor(elapsed / RESPAWN_MS) : 0
  const prev = lastSpawnMs + cycles * RESPAWN_MS
  const next = elapsed < 0 ? lastSpawnMs : prev + RESPAWN_MS
  const remaining = Math.max(0, next - now)
  const progress = elapsed < 0 ? 0 : Math.min(1, (now - prev) / RESPAWN_MS)
  return { prev, next, remaining, progress, projected: cycles > 0 }
}

export function splitDuration(ms) {
  const total = Math.floor(ms / 1000)
  return {
    h: Math.floor(total / 3600),
    m: Math.floor((total % 3600) / 60),
    s: total % 60,
  }
}

export const pad = (n) => String(n).padStart(2, '0')


const dateFmt = new Intl.DateTimeFormat(LOCALE, {
  timeZone: LOCAL_TZ,
  hourCycle: 'h23',
  weekday: 'short',
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
})

export function formatDate(ms) {
  return dateFmt.format(new Date(ms)).replace('.', '')
}

/** Duração compacta como no Regnum Warlords: "2d 3h 20m", "3h 20m", "5m 30s" */
export function formatDuration(ms) {
  const total = Math.floor(ms / 1000)
  const d = Math.floor(total / 86400)
  const h = Math.floor((total % 86400) / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  if (d > 0) return `${d}d ${h}h ${m}m`
  if (h > 0) return `${h}h ${m}m`
  if (m > 0) return `${m}m ${s}s`
  return `${s}s`
}

/** "há 2d 3h", "há 3h 20m", "há 5m" */
export function formatRelativePast(ms) {
  if (ms <= 0) return t('agora')
  const total = Math.floor(ms / 1000)
  const d = Math.floor(total / 86400)
  const h = Math.floor((total % 86400) / 3600)
  const m = Math.floor((total % 3600) / 60)
  if (d > 0) return t('há {x}', { x: `${d}d ${h}h` })
  if (h > 0) return t('há {x}', { x: `${h}h ${m}m` })
  if (m > 0) return t('há {x}', { x: `${m}m` })
  return t('há poucos segundos')
}
