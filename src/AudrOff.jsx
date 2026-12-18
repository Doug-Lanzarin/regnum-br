import { useEffect, useState } from 'react'
import { audrWindow } from './audrWindow.js'
import { t, tb, LOCALE } from './i18n.js'
import LangSwitch from './LangSwitch.jsx'

const when = new Intl.DateTimeFormat(LOCALE, {
  hourCycle: 'h23',
  weekday: 'long',
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'America/Sao_Paulo',
})

function countdown(ms) {
  const s = Math.max(0, Math.floor(ms / 1000))
  const d = Math.floor(s / 86400)
  const h = Math.floor((s % 86400) / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  if (d) return `${d}d ${h}h ${m}m`
  if (h) return `${h}h ${m}m`
  return `${m}m ${sec}s`
}

// flocos de neve (posições fixas para não mudar a cada render)
const SNOW = Array.from({ length: 28 }, (_, i) => {
  const r = (n) => ((Math.sin(i * 12.9898 + n * 78.233) * 43758.5453) % 1 + 1) % 1
  return { x: r(1) * 100, s: 2 + r(2) * 3, d: 9 + r(3) * 10, delay: r(4) * 18, o: 0.25 + r(5) * 0.45, drift: -20 + r(6) * 40 }
})

/** Página mostrada em /audr quando o Audr está fechado */
export default function AudrOff() {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])
  const w = audrWindow(now)

  // abriu enquanto a página estava aberta: vai direto para o mapa
  useEffect(() => {
    if (w.open) window.location.replace('/#audr')
  }, [w.open])

  return (
    <main className="audr-off">
      <div className="lang-bar">
        <LangSwitch />
      </div>
      <div className="audr-snow" aria-hidden="true">
        {SNOW.map((f, i) => (
          <span
            key={i}
            style={{
              left: `${f.x}%`,
              width: f.s,
              height: f.s,
              animationDuration: `${f.d}s`,
              animationDelay: `${-f.delay}s`,
              opacity: f.o,
              '--drift': `${f.drift}px`,
            }}
          />
        ))}
      </div>
      <div className="audr-off-card">
        <div className="audr-off-figure">
          <img src="./audr/audr-npc.png" alt={t('Audr, mercador de Moedas Regnum')} className="audr-off-npc" width="512" height="996" />
          <span className="audr-eye" style={{ left: '44.7%' }} aria-hidden="true" />
          <span className="audr-eye" style={{ left: '53.3%' }} aria-hidden="true" />
        </div>
        <span className="audr-off-badge">
          <span className="audr-off-dot" /> Offline
        </span>
        <h1>{t('O Audr está off')}</h1>
        <p>{tb('O mapa do Audr fica disponível de <b>sexta às 12:00</b> até <b>domingo às 21:00</b> (horário de Brasília).')}</p>
        <div className="audr-off-next">
          <span>{t('Abre em')}</span>
          <strong>{countdown(w.nextStart - now)}</strong>
          <small>{when.format(new Date(w.nextStart))}</small>
        </div>
        <a className="audr-btn audr-off-home" href="/">
          {t('Ir para o início')}
        </a>
      </div>
    </main>
  )
}
