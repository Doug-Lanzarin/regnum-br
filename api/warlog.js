// Função serverless da Vercel: guarda o último estado do monitor de guerra (que roda no PC
// do dono do site) para que os "Logs da guerra" abram em qualquer aparelho.
//  - POST (só com a chave WARLOG_TOKEN): o enviador manda { status, stats } a cada 30 s.
//  - GET (público): devolve o último estado recebido.
// Banco: o mesmo Upstash Redis do Audr. Sem Upstash (rodando local), usa memória.

import { timingSafeEqual } from 'node:crypto'
import { mergeWishes, wishesFromEvents, WINDOW_MS } from '../src/balance.js'
import { mergeHistory, HIST_DAYS } from '../src/warHistory.js'
import { cached, forget, burst, clientIp, ipKey, apiHeaders } from './_guard.js'

const KEY = 'warlog:ra'
const ATTEMPT_KEY = 'warlog:last-attempt' // diagnóstico: última tentativa RECUSADA (sem a chave)
const TTL_S = 7 * 24 * 3600
const MAX_EVENTS = 150
const MAX_BYTES = 900_000
// Histórico compacto das trocas de fortes (o log do monitor só cobre algumas horas):
// cada troca vira [segundos, fortId, novo dono, dono anterior, invasão] — base dos gráficos
const HIST_KEY = 'warlog:hist'
let memoryHist = null
// retrato diário da atividade por hora (o monitor só manda os últimos 7 dias): base dos 30 dias
const HOURS_KEY = 'warlog:hours'
let memoryHours = null

function findEnv(suffix, fallback) {
  if (process.env[fallback]) return process.env[fallback]
  const key = Object.keys(process.env).find((k) => k.endsWith(suffix) && !k.includes('READ_ONLY'))
  return key ? process.env[key] : undefined
}
const REDIS_URL = findEnv('_REST_API_URL', 'UPSTASH_REDIS_REST_URL')
const REDIS_TOKEN = findEnv('_REST_API_TOKEN', 'UPSTASH_REDIS_REST_TOKEN')
const persistent = Boolean(REDIS_URL && REDIS_TOKEN)
let memory = null
let memoryAttempt = null

async function redis(command) {
  const res = await fetch(REDIS_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${REDIS_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(command),
    signal: AbortSignal.timeout(5000),
  })
  if (!res.ok) throw new Error(`Upstash respondeu ${res.status}`)
  return (await res.json()).result
}

function authorized(req) {
  const expected = process.env.WARLOG_TOKEN
  if (!expected) return false
  const got = String(req.headers?.authorization ?? '').replace(/^Bearer\s+/i, '')
  const a = Buffer.from(got)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

async function noteAttempt(result) {
  // no máximo 1 gravação a cada 30 s por instância: POSTs em looping não viram escrita no banco
  if (!burst('warlog:note', 1, 30_000)) return
  const value = JSON.stringify({ at: new Date().toISOString(), result })
  try {
    if (persistent) await redis(['SET', ATTEMPT_KEY, value, 'EX', String(TTL_S)])
    else memoryAttempt = value
  } catch {
    /* diagnóstico não pode derrubar o envio */
  }
}

async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body
  if (typeof req.body === 'string') return JSON.parse(req.body || '{}')
  let raw = ''
  for await (const chunk of req) {
    raw += chunk
    if (raw.length > MAX_BYTES * 2) throw new Error('corpo grande demais')
  }
  return JSON.parse(raw || '{}')
}

/** Último estado salvo do monitor (usado também pelo /api/wz) */
export async function readWarlog() {
  const raw = await readRaw()
  return raw ? JSON.parse(raw) : null
}

/** Retratos diários da atividade por hora (até 35 dias), usados pelo painel do admin */
export async function readHours() {
  const raw = await cached('warlog:hours', 300_000, async () => (persistent ? await redis(['GET', HOURS_KEY]) : memoryHours))
  return raw ? JSON.parse(raw) : { days: {} }
}

/** Histórico compacto das trocas de fortes (usado pelo painel do admin) */
export async function readHistory() {
  const raw = await cached('warlog:hist', 60_000, async () => (persistent ? await redis(['GET', HIST_KEY]) : memoryHist))
  return raw ? JSON.parse(raw) : { since: null, f: [] }
}

// leitura com cache de 10 s por instância (o monitor só envia a cada 30 s):
// GETs em looping, mesmo trocando a URL para escapar da CDN, não viram leituras no banco
const readRaw = () => cached('warlog:raw', 10_000, async () => (persistent ? await redis(['GET', KEY]) : memory))

export default async function handler(req, res) {
  apiHeaders(res)
  const send = (code, body, cache = 'no-store') => {
    res.statusCode = code
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('Cache-Control', cache)
    res.end(JSON.stringify(body))
  }

  try {
    if (req.method === 'GET' || !req.method) {
      const params = new URL(req.url ?? '/', 'http://x').searchParams
      if (params.has('hist')) {
        const raw = await cached('warlog:hist', 60_000, async () => (persistent ? await redis(['GET', HIST_KEY]) : memoryHist))
        // muda pouco e é maior: 2 min de cache na CDN
        return send(200, raw ? JSON.parse(raw) : { since: null, f: [] }, 'public, s-maxage=120, stale-while-revalidate=300')
      }
      const diag = params.has('diag')
      if (diag) {
        const attempt = await cached('warlog:attempt', 10_000, async () => (persistent ? await redis(['GET', ATTEMPT_KEY]) : memoryAttempt))
        return send(200, {
          tokenConfigured: Boolean(process.env.WARLOG_TOKEN),
          persistent,
          lastAttempt: attempt ? JSON.parse(attempt) : null,
        })
      }
      const raw = await readRaw()
      // cache na CDN (30 s, o mesmo ritmo do monitor): muitos visitantes = poucas leituras no Redis
      return send(200, raw ? JSON.parse(raw) : { status: null }, 'public, s-maxage=30, stale-while-revalidate=60')
    }

    if (req.method === 'POST') {
      // rajada de POSTs sem chave: recusa antes de qualquer trabalho
      if (!authorized(req)) {
        if (!burst(`warlog:bad:${ipKey(clientIp(req))}`, 5, 60_000)) return send(429, { error: 'Muitas tentativas.' })
        await noteAttempt(process.env.WARLOG_TOKEN ? 'chave errada (401)' : 'WARLOG_TOKEN não configurado na Vercel (401)')
        return send(401, { error: 'Chave inválida.' })
      }
      let body
      try {
        body = await readBody(req)
      } catch (err) {
        await noteAttempt(`corpo inválido: ${String(err?.message ?? err).slice(0, 120)}`)
        return send(400, { error: 'JSON inválido.' })
      }
      const status = body?.status
      if (!status || typeof status !== 'object' || !Array.isArray(status.eventsLog)) {
        await noteAttempt(`formato inesperado (400): chaves recebidas ${Object.keys(body ?? {}).join(',') || 'nenhuma'}; status.eventsLog ${Array.isArray(status?.eventsLog) ? 'ok' : 'ausente'}`)
        return send(400, { error: 'Envie { status, stats } do monitor.' })
      }
      // Desejos do dragão ficam guardados por 11 dias (o log só cobre algumas horas),
      // para o cálculo do Balanço, que usa os últimos 10 dias
      const previous = persistent ? await redis(['GET', KEY]) : memory
      let oldWishes = []
      try {
        oldWishes = previous ? (JSON.parse(previous).wishes ?? []) : []
      } catch {
        /* valor antigo ilegível: recomeça */
      }
      const keepFrom = Date.now() - WINDOW_MS - 24 * 3600 * 1000
      const wishes = mergeWishes(oldWishes, wishesFromEvents(status.eventsLog))
        .filter((w) => w.at >= keepFrom)
        .slice(0, 200)
      const value = JSON.stringify({
        wishes,
        status: { ...status, eventsLog: status.eventsLog.slice(0, MAX_EVENTS) },
        stats: body.stats && typeof body.stats === 'object' ? body.stats : null,
        receivedAt: new Date().toISOString(),
      })
      if (value.length > MAX_BYTES) {
        await noteAttempt(`dados grandes demais (413): ${value.length} bytes`)
        return send(413, { error: 'Dados grandes demais.' })
      }
      if (persistent) await redis(['SET', KEY, value, 'EX', String(TTL_S)])
      else memory = value
      forget('warlog:raw')
      // histórico dos gráficos: falha aqui não pode derrubar o envio principal
      try {
        const oldHist = persistent ? await redis(['GET', HIST_KEY]) : memoryHist
        const merged = mergeHistory(oldHist ? JSON.parse(oldHist) : null, status.eventsLog)
        if (merged) {
          const histValue = JSON.stringify(merged)
          if (persistent) await redis(['SET', HIST_KEY, histValue, 'EX', String((HIST_DAYS + 5) * 86400)])
          else memoryHist = histValue
          forget('warlog:hist')
        }
      } catch (err) {
        console.error('warlog hist:', err)
      }
      // 1 retrato por dia (UTC) do perfil por hora de 7 dias
      try {
        const byHour = body.stats?.byHourUtc7d
        const today = new Date().toISOString().slice(0, 10)
        if (byHour && typeof byHour === 'object') {
          const old = await readHours()
          if (!old.days?.[today]) {
            const cutDay = new Date(Date.now() - (HIST_DAYS + 1) * 86400_000).toISOString().slice(0, 10)
            const days = Object.fromEntries(Object.entries(old.days ?? {}).filter(([d]) => d >= cutDay))
            days[today] = {
              activity: byHour.activity ?? null,
              invasions: byHour.invasions ?? null,
              gemsStolen: byHour.gemsStolen ?? null,
            }
            const value = JSON.stringify({ days })
            if (value.length < 400_000) {
              if (persistent) await redis(['SET', HOURS_KEY, value, 'EX', String((HIST_DAYS + 5) * 86400)])
              else memoryHours = value
              forget('warlog:hours')
            }
          }
        }
      } catch (err) {
        console.error('warlog hours:', err)
      }
      return send(200, { ok: true })
    }

    res.setHeader('Allow', 'GET, POST')
    return send(405, { error: 'Método não suportado.' })
  } catch (err) {
    console.error('warlog:', err)
    return send(502, { error: 'Não foi possível acessar o banco agora.' })
  }
}
