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
const EVERY_MS = 30_000

if (!TOKEN) {
  console.error('Defina WARLOG_TOKEN com a mesma chave configurada na Vercel.')
  process.exit(1)
}

const time = () => new Date().toLocaleTimeString('pt-BR')
let lastError = ''

async function getJson(path) {
  const res = await fetch(`${MONITOR_URL}${path}`, { signal: AbortSignal.timeout(5000) })
  if (!res.ok) throw new Error(`monitor respondeu ${res.status} em ${path}`)
  return res.json()
}

async function push() {
  try {
    const status = await getJson('/api/ra/wstatus.json')
    const stats = await getJson('/api/ra/stats.json').catch(() => null)
    const res = await fetch(`${SITE_URL}/api/warlog`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ status, stats }),
      signal: AbortSignal.timeout(15000),
    })
    if (!res.ok) throw new Error(`site respondeu ${res.status}: ${(await res.text()).slice(0, 200)}`)
    if (lastError) console.log(`[${time()}] voltou a enviar normalmente`)
    else console.log(`[${time()}] enviado (${status.eventsLog?.length ?? 0} eventos)`)
    lastError = ''
  } catch (err) {
    const msg = err?.message || String(err)
    if (msg !== lastError) console.error(`[${time()}] falha: ${msg}`)
    lastError = msg
  }
}

push()
setInterval(push, EVERY_MS)
