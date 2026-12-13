// Proteções compartilhadas pelas funções da API (arquivo com "_" não vira rota na Vercel).

/** IP real do visitante. Na Vercel, x-vercel-forwarded-for / x-real-ip são escritos pela própria plataforma. */
export function clientIp(req) {
  const h = req.headers ?? {}
  const raw = h['x-vercel-forwarded-for'] ?? h['x-real-ip'] ?? h['x-forwarded-for'] ?? req.socket?.remoteAddress ?? 'anon'
  return String(raw).split(',')[0].trim().slice(0, 64) || 'anon'
}

/**
 * Chave usada para limites e bloqueios. Em IPv6 cada pessoa/casa recebe um bloco /64 inteiro
 * (milhões de endereços), então trocar de endereço não escapa: o bloqueio vale para o /64.
 */
export function ipKey(ip) {
  const s = String(ip).toLowerCase().replace(/^::ffff:(?=\d+\.)/, '')
  if (!s.includes(':')) return s
  const [head, tail = ''] = s.split('::')
  const a = head ? head.split(':') : []
  const b = tail ? tail.split(':') : []
  const full = s.includes('::') ? [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b] : a
  return full.slice(0, 4).map((p) => p.replace(/^0+(?=.)/, '')).join(':') + '::/64'
}

/**
 * Bloqueia POST vindo de outros sites (formulário/script em página de terceiros rodando no navegador
 * de alguém). Sem cabeçalho Origin (ex.: monitor, curl) passa: esses são tratados por chave/limite.
 */
export function foreignOrigin(req) {
  const origin = req.headers?.origin
  if (!origin) return false
  const host = req.headers?.['x-forwarded-host'] ?? req.headers?.host
  try {
    return new URL(origin).host !== host
  } catch {
    return true
  }
}

/**
 * Pedido que não veio do site aberto num navegador: programas de testar API (Insomnia, Postman,
 * curl, scripts em Python/Node...) ou sem o cabeçalho Origin, que todo navegador moderno envia em POST.
 */
const TOOL_UA = /insomnia|postman|curl|wget|httpie|python|aiohttp|axios|node-fetch|undici|okhttp|go-http|java\/|libwww|bruno|thunder|httpclient|powershell|insomnium|hoppscotch|scrapy|headless/i
export function notBrowser(req) {
  const h = req.headers ?? {}
  const ua = String(h['user-agent'] ?? '')
  if (!ua || TOOL_UA.test(ua) || !/mozilla\//i.test(ua)) return true
  if (!h.origin) return true
  return foreignOrigin(req)
}

/** Lê o corpo JSON com limite de tamanho */
export async function readJson(req, maxBytes = 4096) {
  if (req.body && typeof req.body === 'object') return req.body
  if (typeof req.body === 'string') {
    if (req.body.length > maxBytes) throw new Error('corpo grande demais')
    return JSON.parse(req.body || '{}')
  }
  let raw = ''
  for await (const chunk of req) {
    raw += chunk
    if (raw.length > maxBytes) throw new Error('corpo grande demais')
  }
  return JSON.parse(raw || '{}')
}

/**
 * Cache em memória da instância: muitas leituras seguidas (ou um script em looping trocando
 * a URL para escapar do cache da CDN) viram no máximo 1 leitura no banco a cada ttlMs.
 */
const memo = new Map()
export async function cached(key, ttlMs, load) {
  const hit = memo.get(key)
  if (hit && hit.until > Date.now()) return hit.value
  if (hit?.pending) return hit.pending
  const pending = load()
  memo.set(key, { until: 0, pending, value: hit?.value })
  try {
    const value = await pending
    memo.set(key, { until: Date.now() + ttlMs, value })
    return value
  } catch (err) {
    memo.delete(key)
    throw err
  }
}
export const forget = (key) => memo.delete(key)

/** Limite simples por instância (sem custo de banco), para frear rajadas antes de tocar no Redis */
const hits = new Map()
export function burst(key, max, windowMs) {
  const now = Date.now()
  const e = hits.get(key)
  if (!e || e.reset <= now) {
    hits.set(key, { n: 1, reset: now + windowMs })
    if (hits.size > 5000) for (const [k, v] of hits) if (v.reset <= now) hits.delete(k)
    return true
  }
  e.n++
  return e.n <= max
}

/** Cabeçalhos de segurança comuns às respostas JSON */
export function apiHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Robots-Tag', 'noindex')
}
