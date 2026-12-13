// Vercel Routing Middleware: roda antes de qualquer página ou API.
// IPs bloqueados (pelo looping no Audr ou manualmente no painel) não abrem mais o site
// em nenhuma aba nem usam a API. O bloqueio vale para o bloco /64 inteiro no IPv6.
// O painel de admin fica de fora, para o dono nunca se trancar do lado de fora.
// Se o banco não responder, o site abre normalmente (nunca derruba o site por causa disto).

import { ipKey } from './api/_guard.js'

export const config = {
  matcher: ['/', '/index.html', '/audr', '/audr/', '/api/audr', '/api/wz', '/api/warlog'],
}

// mesmas variáveis que a API usa (a integração da Vercel cria com prefixo, ex.: KV_)
function env(suffix, fallback) {
  if (process.env[fallback]) return process.env[fallback]
  for (const n of ['KV', 'STORAGE', 'UPSTASH_REDIS']) if (process.env[`${n}${suffix}`]) return process.env[`${n}${suffix}`]
  try {
    const key = Object.keys(process.env).find((k) => k.endsWith(suffix) && !k.includes('READ_ONLY'))
    return key ? process.env[key] : undefined
  } catch {
    return undefined
  }
}
const REDIS_URL = env('_REST_API_URL', 'UPSTASH_REDIS_REST_URL')
const REDIS_TOKEN = env('_REST_API_TOKEN', 'UPSTASH_REDIS_REST_TOKEN')

// cache por instância: no máximo 1 consulta ao banco a cada 30 s por IP
const seen = new Map()
const TTL_MS = 30_000

async function isBanned(ip) {
  const key = ipKey(ip)
  const hit = seen.get(key)
  if (hit && hit.until > Date.now()) return hit.banned
  if (hit?.pending) return hit.pending
  const pending = lookup(ip, key)
  seen.set(key, { until: 0, pending })
  try {
    return await pending
  } catch (err) {
    seen.delete(key)
    throw err
  }
}

async function lookup(ip, key) {
  // bloqueios novos usam o bloco /64; os antigos podem estar pelo IP exato
  const res = await fetch(REDIS_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${REDIS_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(['MGET', `audr:ban:${key}`, `audr:ban:${ip}`]),
    signal: AbortSignal.timeout(1500),
  })
  if (!res.ok) throw new Error(`Upstash ${res.status}`)
  const { result } = await res.json()
  const banned = Array.isArray(result) && result.some(Boolean)
  if (seen.size > 5000) seen.clear()
  seen.set(key, { banned, until: Date.now() + TTL_MS })
  return banned
}

const next = () => new Response(null, { headers: { 'x-middleware-next': '1' } })

const BLOCKED_HTML = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>Acesso bloqueado</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0e0f13;color:#e8e6e1;
font:16px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;text-align:center;padding:24px}
h1{font-size:22px;margin:0 0 8px}p{color:#9a9aa3;margin:0;max-width:420px}</style></head>
<body><main><h1>Acesso bloqueado</h1><p>Este endereço foi bloqueado por uso abusivo do site.</p></main></body></html>`

export default async function middleware(request) {
  if (!REDIS_URL || !REDIS_TOKEN) return next()
  const h = request.headers
  const ip = (h.get('x-vercel-forwarded-for') ?? h.get('x-real-ip') ?? h.get('x-forwarded-for') ?? '').split(',')[0].trim()
  if (!ip) return next()
  try {
    if (!(await isBanned(ip))) return next()
  } catch {
    return next()
  }
  const path = new URL(request.url).pathname
  const headers = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' }
  if (path.startsWith('/api/')) {
    return new Response(JSON.stringify({ error: 'Acesso bloqueado.' }), {
      status: 403,
      headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8', 'X-Blocked': '1' },
    })
  }
  return new Response(BLOCKED_HTML, { status: 403, headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' } })
}
