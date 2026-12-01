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
async function getJson(url, local = true) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), local ? TIMEOUT_MS : 8_000)
  try {
    const res = await fetch(url, {
      cache: local ? 'no-store' : 'default',
      signal: controller.signal,
      // Local Network Access do Chrome: 127.0.0.1 é "loopback" (com 'local' o Chrome bloqueia).
      // Navegadores que não conhecem a opção simplesmente a ignoram.
      ...(local ? { targetAddressSpace: 'loopback' } : {}),
    })
    if (!res.ok) return null
    return await res.json()
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

/**
 * A cada 30 s (com a página visível): tenta o monitor local, se ativado neste navegador;
 * senão lê a cópia que o monitor envia ao site (/api/warlog). null = sem dados.
 */
export function useLocalMonitor() {
  const [state, setState] = useState(null)

  useEffect(() => {
    const useLocal = monitorEnabled()
    let alive = true
    let timer = null

    const load = async () => {
      if (document.hidden) return
      let next = null
      if (useLocal) {
        const status = await getJson(`${LOCAL_MONITOR_URL}/api/ra/wstatus.json`)
        const stats = status ? await getJson(`${LOCAL_MONITOR_URL}/api/ra/stats.json`) : null
        if (status) next = { status, stats, via: 'local' }
      }
      // o site guarda os desejos do dragão dos últimos dias (para o Balanço)
      const site = await getJson(`./api/warlog?t=${Math.floor(Date.now() / POLL_MS)}`, false)
      if (next && site?.wishes) next.wishes = site.wishes
      if (!next) {
        // cópia enviada pelo monitor ao site: funciona em qualquer aparelho
        if (site?.status) next = { status: site.status, stats: site.stats ?? null, wishes: site.wishes ?? [], via: 'site' }
      }
      if (alive) setState((prev) => next ?? (prev?.via === 'site' ? prev : null))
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
