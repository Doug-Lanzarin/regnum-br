// Envia o estado do monitor de guerra local para o site, para os "Logs da guerra"
// abrirem em qualquer aparelho (celular incluído).
//
// Uso (Node 18+), no mesmo PC onde o monitor roda em http://127.0.0.1:3030:
//   Windows (PowerShell):  $env:WARLOG_TOKEN="sua-chave"; node push-warlog.mjs
//   Linux/macOS:           WARLOG_TOKEN=sua-chave node push-warlog.mjs
// A chave é a mesma da variável WARLOG_TOKEN configurada na Vercel.
// Opcional: SITE_URL (padrão https://regnum-br.vercel.app) e MONITOR_URL.

const SITE_URL = (process.env.SITE_URL || 'https://regnum-br.vercel.app').replace(/\/$/, '')
const MONITOR_URL = (process.env.MONITOR_URL || 'http://127.0.0.1:3030').replace(/\/$/, '')
const TOKEN = process.env.WARLOG_TOKEN
const EVERY_MS = Number(process.env.EVERY_MS) || 30_000
// Só envia quando algo muda (evento novo, estatística, fonte fora do ar...).
// Sem mudanças, manda um "sinal de vida" a cada 5 min para o site saber que o monitor está ligado.
const HEARTBEAT_MS = 5 * 60_000

if (!TOKEN) {
  console.error('Defina WARLOG_TOKEN com a mesma chave configurada na Vercel.')
  process.exit(1)
}

const time = () => new Date().toLocaleTimeString('pt-BR')
let lastError = ''
let lastSignature = ''
let lastSentAt = 0

// Campos que mudam a cada leitura mesmo sem novidade ficam fora da comparação
const signature = (status, stats) =>
  JSON.stringify({
    events: (status.eventsLog ?? []).map((e) => e.id ?? `${e.at}|${e.message}`),
    source: status.source?.ok ?? null,
    stats: stats?.periods ?? stats ?? null,
  })

async function getJson(path) {
  const res = await fetch(`${MONITOR_URL}${path}`, { signal: AbortSignal.timeout(5000) })
  if (!res.ok) throw new Error(`monitor respondeu ${res.status} em ${path}`)
  return res.json()
}

async function push() {
  try {
    const status = await getJson('/api/ra/wstatus.json')
    const stats = await getJson('/api/ra/stats.json').catch(() => null)
    const sig = signature(status, stats)
    const changed = sig !== lastSignature
    if (!changed && Date.now() - lastSentAt < HEARTBEAT_MS && !lastError) return
    const res = await fetch(`${SITE_URL}/api/warlog`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ status, stats }),
      signal: AbortSignal.timeout(15000),
    })
    if (!res.ok) throw new Error(`site respondeu ${res.status}: ${(await res.text()).slice(0, 200)}`)
    lastSignature = sig
    lastSentAt = Date.now()
    if (lastError) console.log(`[${time()}] voltou a enviar normalmente`)
    else if (changed) console.log(`[${time()}] enviado (${status.eventsLog?.length ?? 0} eventos)`)
    else console.log(`[${time()}] sem novidades, sinal de vida enviado`)
    lastError = ''
  } catch (err) {
    const msg = err?.message || String(err)
    if (msg !== lastError) console.error(`[${time()}] falha: ${msg}`)
    lastError = msg
  }
}

push()
setInterval(push, EVERY_MS)
