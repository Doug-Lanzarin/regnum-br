// Função serverless da Vercel: guarda UMA marcação no mapa do Audr, compartilhada por todos.
// Só aceita marcações de sexta 12:00 até domingo 16:00 (horário de Brasília);
// a marcação expira sozinha no domingo às 16:00.
// Banco: Upstash Redis (instalado pela Vercel em Storage → Marketplace).
// Sem as variáveis do Upstash (ex.: rodando local), usa memória só para teste.

import { audrWindow } from '../src/audrWindow.js'

const KEY = 'audr:mark'
// A integração da Vercel cria as variáveis com o prefixo escolhido (KV_, STORAGE_, ...):
// procura qualquer par *_REST_API_URL / *_REST_API_TOKEN, além dos nomes padrão do Upstash.
function findEnv(suffix, fallback) {
  if (process.env[fallback]) return process.env[fallback]
  const key = Object.keys(process.env).find((k) => k.endsWith(suffix) && !k.includes('READ_ONLY'))
  return key ? process.env[key] : undefined
}
const REDIS_URL = findEnv('_REST_API_URL', 'UPSTASH_REDIS_REST_URL')
const REDIS_TOKEN = findEnv('_REST_API_TOKEN', 'UPSTASH_REDIS_REST_TOKEN')

// Proteção contra "looping" (script marcando sem parar):
//  - cada IP só marca de novo depois de COOLDOWN_S segundos;
//  - mais de MAX_TRIES tentativas numa hora = IP bloqueado para sempre (e a marcação dele some);
//  - toda tentativa vai para um registro (com IP) que só o administrador lê.
const COOLDOWN_S = 60
const MAX_TRIES = 15
const BAN_S = 0 // 0 = permanente
const LOG_KEY = 'audr:log'
const LOG_MAX = 200

// memória local (sem Upstash): chave → { value, expiresAt }
const mem = new Map()
const memGet = (k) => {
  const e = mem.get(k)
  if (!e) return null
  if (e.expiresAt && e.expiresAt <= Date.now()) {
    mem.delete(k)
    return null
  }
  return e.value
}
const memSet = (k, value, ttlMs) => mem.set(k, { value, expiresAt: ttlMs ? Date.now() + ttlMs : 0 })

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

const persistent = Boolean(REDIS_URL && REDIS_TOKEN)
// chave/valor genérico (usado também pelo painel de admin)
export const kv = {
  async get(k) {
    return persistent ? redis(['GET', k]) : memGet(k)
  },
  async set(k, v, ttlS) {
    if (persistent) return redis(['SET', k, String(v), 'EX', String(ttlS)])
    memSet(k, String(v), ttlS * 1000)
  },
  async del(k) {
    if (persistent) return redis(['DEL', k])
    mem.delete(k)
  },
  async incr(k, ttlS) {
    if (persistent) {
      const n = await redis(['INCR', k])
      if (n === 1) await redis(['EXPIRE', k, String(ttlS)])
      return n
    }
    const e = mem.get(k)
    const n = (memGet(k) ?? 0) + 1
    memSet(k, n, n === 1 ? ttlS * 1000 : e.expiresAt - Date.now())
    return n
  },
}

export const store = {
  persistent,
  async get() {
    return persistent ? redis(['GET', KEY]) : memGet(KEY)
  },
  async set(value, expiresAt) {
    if (persistent) return redis(['SET', KEY, value, 'PXAT', String(expiresAt)])
    memSet(KEY, value, expiresAt - Date.now())
  },
  async clear() {
    if (persistent) return redis(['DEL', KEY])
    mem.delete(KEY)
  },
  /** true se o IP está bloqueado */
  async banned(ip) {
    if (!persistent) return Boolean(memGet(`audr:ban:${ip}`))
    const hit = Boolean(await redis(['GET', `audr:ban:${ip}`]))
    if (hit) await redis(['PERSIST', `audr:ban:${ip}`]) // bloqueios antigos com prazo viram permanentes
    return hit
  },
  async ban(ip, seconds, reason) {
    const v = JSON.stringify({ at: Date.now(), reason })
    // sem prazo (seconds vazio/0) = bloqueado para sempre, até alguém desbloquear no painel
    if (persistent) return redis(seconds ? ['SET', `audr:ban:${ip}`, v, 'EX', String(seconds)] : ['SET', `audr:ban:${ip}`, v])
    memSet(`audr:ban:${ip}`, v, seconds ? seconds * 1000 : 0)
  },
  async unban(ip) {
    if (persistent) return redis(['DEL', `audr:ban:${ip}`])
    mem.delete(`audr:ban:${ip}`)
  },
  async bans() {
    if (!persistent) {
      return [...mem.keys()].filter((k) => k.startsWith('audr:ban:') && memGet(k)).map((k) => ({ ip: k.slice(9), ...JSON.parse(memGet(k)), expiresIn: mem.get(k).expiresAt ? Math.round((mem.get(k).expiresAt - Date.now()) / 1000) : -1 }))
    }
    const keys = (await redis(['KEYS', 'audr:ban:*'])) ?? []
    const out = []
    for (const k of keys) {
      await redis(['PERSIST', k]) // todo bloqueio é permanente até desbloquear no painel
      const [v, ttl] = await Promise.all([redis(['GET', k]), redis(['TTL', k])])
      if (v) out.push({ ip: k.slice(9), ...JSON.parse(v), expiresIn: ttl })
    }
    return out
  },
  /** conta uma tentativa do IP nesta hora e devolve o total */
  async tries(ip) {
    return kv.incr(`audr:tries:${ip}`, 3600)
  },
  /** true se o IP pode marcar agora (1 marcação a cada COOLDOWN_S) */
  async allow(ip) {
    const k = `audr:rl:${ip}`
    if (persistent) return (await redis(['SET', k, '1', 'NX', 'EX', String(COOLDOWN_S)])) === 'OK'
    if (memGet(k)) return false
    memSet(k, 1, COOLDOWN_S * 1000)
    return true
  },
  async log(entry) {
    const v = JSON.stringify(entry)
    if (persistent) {
      await redis(['LPUSH', LOG_KEY, v])
      await redis(['LTRIM', LOG_KEY, '0', String(LOG_MAX - 1)])
      return redis(['EXPIRE', LOG_KEY, String(8 * 86400)])
    }
    const list = memGet(LOG_KEY) ?? []
    memSet(LOG_KEY, [v, ...list].slice(0, LOG_MAX))
  },
  async readLog() {
    const list = persistent ? ((await redis(['LRANGE', LOG_KEY, '0', String(LOG_MAX - 1)])) ?? []) : (memGet(LOG_KEY) ?? [])
    return list.map((x) => JSON.parse(x))
  },
}

export async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body
  if (typeof req.body === 'string') return JSON.parse(req.body || '{}')
  let raw = ''
  for await (const chunk of req) raw += chunk
  return JSON.parse(raw || '{}')
}

/** IP real do visitante (na Vercel, x-vercel-forwarded-for não pode ser forjado pelo cliente) */
export function clientIp(req) {
  const h = req.headers ?? {}
  const raw = h['x-vercel-forwarded-for'] ?? h['x-real-ip'] ?? h['x-forwarded-for'] ?? req.socket?.remoteAddress ?? 'anon'
  return String(raw).split(',')[0].trim() || 'anon'
}

/** Chave de administrador: AUDR_ADMIN_TOKEN (ou, se não existir, a mesma WARLOG_TOKEN do monitor) */
function isAdmin(req) {
  const expected = process.env.AUDR_ADMIN_TOKEN || process.env.WARLOG_TOKEN
  const got = String(req.headers?.authorization ?? '').replace(/^Bearer\s+/i, '')
  return Boolean(expected) && got === expected
}

/** Localização aproximada que a própria Vercel informa (cidade/estado/país do provedor de internet) */
export function clientGeo(req) {
  const h = req.headers ?? {}
  const dec = (v) => {
    try {
      return v ? decodeURIComponent(String(v)) : ''
    } catch {
      return String(v)
    }
  }
  const parts = [dec(h['x-vercel-ip-city']), dec(h['x-vercel-ip-country-region']), dec(h['x-vercel-ip-country'])].filter(Boolean)
  return parts.join(', ')
}

const publicMark = (m) => (m ? { x: m.x, y: m.y, at: m.at, name: m.name } : null)

export default async function handler(req, res) {
  const send = (status, body) => {
    res.statusCode = status
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('Cache-Control', 'no-store')
    res.end(JSON.stringify(body))
  }

  // AUDR_FAKE_NOW: só para testes locais (simula um horário dentro da janela)
  const now = process.env.AUDR_FAKE_NOW ? Date.parse(process.env.AUDR_FAKE_NOW) : Date.now()
  const win = audrWindow(now)
  const base = { open: win.open, end: win.end, nextStart: win.nextStart, persistent: store.persistent }
  const url = new URL(req.originalUrl ?? req.url ?? '/', 'http://x')

  try {
    // ---- administração: ver registro, bloquear/desbloquear IP, limpar a marcação ----
    if (url.searchParams.has('admin')) {
      if (!isAdmin(req)) return send(401, { error: 'Chave de administrador inválida.' })
      if (req.method === 'POST') {
        const body = await readBody(req)
        const ip = String(body.ip ?? '').trim()
        if (body.action === 'ban' && ip) {
          await store.ban(ip, 0, 'manual')
          const raw = await store.get()
          const m = raw ? JSON.parse(raw) : null
          if (m?.ip === ip) await store.clear()
        } else if (body.action === 'unban' && ip) {
          await store.unban(ip)
        } else if (body.action === 'clear') {
          await store.clear()
        } else {
          return send(400, { error: 'Use action: ban | unban | clear (ban/unban precisam de ip).' })
        }
      }
      const raw = await store.get()
      return send(200, { mark: raw ? JSON.parse(raw) : null, bans: await store.bans(), log: await store.readLog() })
    }

    if (req.method === 'GET' || !req.method) {
      let mark = null
      if (win.open) {
        const raw = await store.get()
        mark = raw ? JSON.parse(raw) : null
        if (mark && mark.at < win.start) mark = null // sobra de outra semana
      }
      return send(200, { ...base, mark: publicMark(mark) })
    }

    if (req.method === 'POST') {
      if (!win.open) return send(403, { ...base, error: 'O mapa do Audr só abre de sexta 12:00 até domingo 16:00.' })
      const ip = clientIp(req)
      const body = await readBody(req).catch(() => ({}))
      const x = Number(body.x)
      const y = Number(body.y)
      const name = String(body.name ?? '')
        .replace(/[\u0000-\u001f\u007f<>]/g, '')
        .trim()
        .slice(0, 24)
      const geo = clientGeo(req)
      const entry = { at: now, ip, geo, name, x, y, ua: String(req.headers?.['user-agent'] ?? '').slice(0, 120) }

      if (await store.banned(ip)) {
        await store.log({ ...entry, result: 'bloqueado' })
        return send(403, { ...base, error: 'Você foi bloqueado por marcar o Audr repetidamente.' })
      }
      const tries = await store.tries(ip)
      if (tries > MAX_TRIES) {
        await store.ban(ip, BAN_S, `auto: ${tries} tentativas em 1 h`)
        const raw = await store.get()
        const cur = raw ? JSON.parse(raw) : null
        if (cur?.ip === ip) await store.clear() // a marcação de quem fez looping some
        await store.log({ ...entry, result: 'bloqueado (auto)' })
        return send(403, { ...base, error: 'Você foi bloqueado por marcar o Audr repetidamente.' })
      }
      if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 1 || y < 0 || y > 1) {
        return send(400, { ...base, error: 'Posição inválida.' })
      }
      if (!name) return send(400, { ...base, error: 'Informe seu nome para marcar.' })
      if (!(await store.allow(ip))) {
        await store.log({ ...entry, result: 'espera' })
        return send(429, { ...base, error: 'Aguarde 1 minuto para marcar de novo.' })
      }
      const mark = { x: Math.round(x * 10000) / 10000, y: Math.round(y * 10000) / 10000, at: now, name, ip, geo }
      await store.set(JSON.stringify(mark), win.end)
      await store.log({ ...entry, result: 'ok' })
      return send(200, { ...base, mark: publicMark(mark) })
    }

    res.setHeader('Allow', 'GET, POST')
    return send(405, { error: 'Método não suportado.' })
  } catch (err) {
    console.error('audr:', err)
    return send(502, { ...base, error: 'Não foi possível acessar o banco agora.' })
  }
}
