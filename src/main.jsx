import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import AudrOff from './AudrOff.jsx'
import InstallGuide from './InstallGuide.jsx'
import { audrWindow } from './audrWindow.js'
import './styles.css'

// Link direto /audr: aberto → vai para a aba do mapa; fechado → página "Audr está off"
const isAudrPath = window.location.pathname.replace(/\/+$/, '') === '/audr'
let Root = App
if (isAudrPath) {
  if (audrWindow().open) window.history.replaceState(null, '', '/#audr')
  else Root = AudrOff
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Root />
    <InstallGuide />
  </StrictMode>,
)

// Os alertas foram removidos: desliga o service worker que eles usavam em quem já tinha instalado
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then((regs) => regs.forEach((r) => r.unregister())).catch(() => {})
}


// IP bloqueado com o site já aberto: a API responde "X-Blocked" → recarrega e o servidor mostra a tela de bloqueio
const nativeFetch = window.fetch.bind(window)
window.fetch = async (...args) => {
  const res = await nativeFetch(...args)
  if (res.status === 403 && res.headers.get('X-Blocked') === '1') window.location.reload()
  return res
}
