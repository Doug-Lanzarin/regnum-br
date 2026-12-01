import { useEffect, useState } from 'react'

// Monitor local (Node.js) que roda no PC do dono do site e lê o War Status oficial.
export const LOCAL_MONITOR_URL = 'http://127.0.0.1:3030'

const POLL_MS = 30_000
const TIMEOUT_MS = 2_000
const OPT_IN_KEY = 'regnum-br:local-monitor'

/**
 * O monitor só é consultado quando foi ativado neste navegador:
 *  - abrir o site uma vez com ?monitor=1 (desativa com ?monitor=0), ou
 *  - rodar o site em localhost (npm run dev / preview).
 * Assim os outros visitantes não recebem o pedido de permissão de "rede local" do Chrome.
 */
function monitorEnabled() {
  try {
    const param = new URLSearchParams(window.location.search).get('monitor')
    if (param === '1') localStorage.setItem(OPT_IN_KEY, '1')
    if (param === '0') localStorage.removeItem(OPT_IN_KEY)
    if (localStorage.getItem(OPT_IN_KEY) === '1') return true
  } catch {
    /* sem armazenamento: segue a regra do localhost */
  }
  return ['localhost', '127.0.0.1'].includes(window.location.hostname)
}

/** GET silencioso: qualquer falha (rede, CORS, permissão negada, timeout) vira null */
async function getJson(path) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const res = await fetch(`${LOCAL_MONITOR_URL}${path}`, {
      cache: 'no-store',
      signal: controller.signal,
      // Local Network Access do Chrome: 127.0.0.1 é "loopback" (com 'local' o Chrome bloqueia).
      // Navegadores que não conhecem a opção simplesmente a ignoram.
      targetAddressSpace: 'loopback',
    })
    if (!res.ok) return null
    return await res.json()
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

/** Consulta o monitor a cada 30 s enquanto a página está visível. null = monitor indisponível */
export function useLocalMonitor() {
  const [state, setState] = useState(null)

  useEffect(() => {
    if (!monitorEnabled()) return undefined
    let alive = true
    let timer = null

    const load = async () => {
      if (document.hidden) return
      const status = await getJson('/api/ra/wstatus.json')
      const stats = status ? await getJson('/api/ra/stats.json') : null
      if (alive) setState(status ? { status, stats } : null)
    }
    const schedule = () => {
      clearInterval(timer)
      timer = setInterval(load, POLL_MS)
    }
    const onVisible = () => {
      if (!document.hidden) {
        load()
        schedule()
      }
    }

    load()
    schedule()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      alive = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])

  return state
}
