import { useEffect, useState } from 'react'
import { t, tb } from './i18n.js'

// Passo a passo para instalar o site como app, conforme o sistema aberto (iPhone/iPad ou Android).
// Não aparece no computador, nem quando o site já está aberto como app instalado.
// Aparece de novo a cada vez que a página é aberta ou recarregada; "Agora não" só fecha nesta visita.

const SHOW_DELAY_MS = 1500

function platform() {
  const ua = navigator.userAgent || ''
  // iPad no iPadOS se apresenta como Mac: reconhece pelo toque
  const ios = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1)
  const android = /Android/i.test(ua)
  // navegadores dentro de outros apps não instalam: Instagram, Facebook, Discord, WhatsApp, TikTok...
  const inApp = /FBAN|FBAV|Instagram|Discord|WhatsApp|Line\/|Twitter|TikTok|musical_ly|Snapchat|Telegram|; wv\)/i.test(ua)
  const iosOtherBrowser = ios && /CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua)
  // Android: cada navegador tem o menu e o nome da opção em lugares diferentes
  const browser = !android
    ? null
    : /SamsungBrowser/i.test(ua)
      ? 'samsung'
      : /Firefox|EdgA|OPR|OPT|YaBrowser|UCBrowser|MiuiBrowser|HeyTap|Vivaldi|DuckDuckGo/i.test(ua)
        ? 'other'
        : 'chrome'
  return { ios, android, inApp, iosOtherBrowser, browser }
}

const installed = () =>
  window.matchMedia?.('(display-mode: standalone)').matches ||
  window.matchMedia?.('(display-mode: fullscreen)').matches ||
  window.navigator.standalone === true

// limpa a regra antiga ("esconder por 7 dias") de quem já tinha tocado em "Agora não"
try {
  localStorage.removeItem('regnum-br:install-hidden-until')
} catch {
  /* sem armazenamento */
}

const Icon = {
  share: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 3.5v11M8 7l4-3.5L16 7" />
      <path d="M8.5 10H7a2 2 0 0 0-2 2v6.5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V12a2 2 0 0 0-2-2h-1.5" />
    </svg>
  ),
  plusSquare: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="4" y="4" width="16" height="16" rx="4" />
      <path d="M12 8.5v7M8.5 12h7" />
    </svg>
  ),
  dotsH: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="6" cy="12" r="1.6" />
      <circle cx="12" cy="12" r="1.6" />
      <circle cx="18" cy="12" r="1.6" />
    </svg>
  ),
  dotsV: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="6" r="1.6" />
      <circle cx="12" cy="12" r="1.6" />
      <circle cx="12" cy="18" r="1.6" />
    </svg>
  ),
  check: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="m6 12.5 4 4 8-9" />
    </svg>
  ),
  globe: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="8.5" />
      <path d="M3.5 12h17M12 3.5c2.4 2.4 3.5 5.3 3.5 8.5s-1.1 6.1-3.5 8.5c-2.4-2.4-3.5-5.3-3.5-8.5s1.1-6.1 3.5-8.5z" />
    </svg>
  ),
}

function stepsFor(p) {
  if (p.inApp) {
    return [
      { icon: Icon.dotsH, text: p.ios ? t('Toque no menu deste app (⋯ ou ⋮) no canto da tela.') : t('Toque no menu deste app (⋮ ou ⋯) no canto da tela.') },
      { icon: Icon.globe, text: p.ios ? tb('Escolha <b>Abrir no Safari</b> (ou "Abrir no navegador").') : tb('Escolha <b>Abrir no Chrome</b> (ou "Abrir no navegador").') },
      { icon: Icon.check, text: t('Lá, abra o site de novo e siga o passo a passo para instalar.') },
    ]
  }
  if (p.ios) {
    return [
      {
        icon: Icon.share,
        text: p.iosOtherBrowser
          ? tb('Toque em <b>Compartilhar</b> (quadrado com seta para cima), na barra do navegador.')
          : tb('Toque em <b>Compartilhar</b> (quadrado com seta para cima). Se não aparecer, toque em <b>⋯</b> e depois em Compartilhar.'),
      },
      { icon: Icon.plusSquare, text: tb('Role a lista e toque em <b>Adicionar à Tela de Início</b>.') },
      { icon: Icon.check, text: tb('Deixe <b>Abrir como App Web</b> ligado e toque em <b>Adicionar</b>. O ícone do Regnum BR aparece na tela inicial.') },
    ]
  }
  if (p.browser === 'samsung') {
    return [
      { icon: Icon.dotsV, text: tb('Toque no menu <b>⋮</b> (ou <b>≡</b>) na barra de baixo, no canto direito.') },
      { icon: Icon.plusSquare, text: tb('Toque em <b>Adicionar página a</b> e escolha <b>Tela inicial</b>.') },
      { icon: Icon.check, text: tb('Confirme em <b>Adicionar</b>. O ícone do Regnum BR aparece na tela inicial.') },
    ]
  }
  if (p.browser === 'other') {
    return [
      { icon: Icon.dotsV, text: tb('Toque no menu do navegador (<b>⋮</b> ou <b>≡</b>), em cima ou na barra de baixo.') },
      { icon: Icon.plusSquare, text: tb('Toque em <b>Instalar</b> ou <b>Adicionar à tela inicial</b>.') },
      { icon: Icon.check, text: tb('Confirme. O ícone do Regnum BR aparece na tela inicial.') },
    ]
  }
  return [
    { icon: Icon.dotsV, text: tb('Toque no menu <b>⋮</b> do Chrome, no canto superior direito.') },
    { icon: Icon.plusSquare, text: tb('Toque em <b>Instalar app</b> (ou <b>Adicionar à tela inicial</b>).') },
    { icon: Icon.check, text: tb('Confirme em <b>Instalar</b>. O ícone do Regnum BR aparece na tela inicial.') },
  ]
}

export default function InstallGuide() {
  const [p] = useState(platform)
  const [open, setOpen] = useState(false)
  const [prompt, setPrompt] = useState(null)

  useEffect(() => {
    if (!(p.ios || p.android) || installed()) return
    // Android/Chrome: quando o navegador permite, instala com um toque
    const onPrompt = (e) => {
      e.preventDefault()
      setPrompt(e)
    }
    const onInstalled = () => setOpen(false)
    window.addEventListener('beforeinstallprompt', onPrompt)
    window.addEventListener('appinstalled', onInstalled)
    const id = setTimeout(() => setOpen(true), SHOW_DELAY_MS)
    return () => {
      clearTimeout(id)
      window.removeEventListener('beforeinstallprompt', onPrompt)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [p])

  useEffect(() => {
    if (!open) return
    const onKey = (e) => e.key === 'Escape' && later()
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  if (!open) return null

  function later() {
    setOpen(false)
  }

  async function installNow() {
    prompt.prompt()
    const choice = await prompt.userChoice.catch(() => null)
    setPrompt(null)
    if (choice?.outcome === 'accepted') setOpen(false)
  }

  const system = p.inApp ? null : p.ios ? 'iPhone / iPad' : p.browser === 'samsung' ? 'Android · Samsung Internet' : 'Android'
  const steps = stepsFor(p)

  return (
    <div className="ig-backdrop" onClick={later}>
      <section
        className="ig-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ig-title"
        onClick={(e) => e.stopPropagation()}
      >
        <span className="ig-grab" aria-hidden="true" />
        <header className="ig-head">
          <img src="./icon-192.png" alt="" width="52" height="52" className="ig-app-icon" />
          <div>
            <h2 id="ig-title">{p.inApp ? t('Abra no navegador para instalar') : t('Instale o Regnum BR')}</h2>
            <p>
              {p.inApp
                ? t('Navegadores dentro de outros apps não instalam sites. Abra no navegador do celular.')
                : t('Abra como um app, em tela cheia, direto da tela inicial.')}
            </p>
          </div>
        </header>

        {system && <span className="ig-system">{system}</span>}

        {prompt && !p.inApp ? (
          <button type="button" className="ig-primary" onClick={installNow}>
            {t('Instalar agora')}
          </button>
        ) : (
          <ol className="ig-steps">
            {steps.map((s, i) => (
              <li key={i}>
                <span className="ig-num">{i + 1}</span>
                <span className="ig-icon">{s.icon}</span>
                <span className="ig-text">{s.text}</span>
              </li>
            ))}
          </ol>
        )}

        {p.ios && !p.inApp && (
          <div className="ig-pointer" aria-hidden="true">
            {Icon.share}
            <span>{t('O botão Compartilhar fica na barra do Safari')}</span>
          </div>
        )}

        <button type="button" className="ig-later" onClick={later}>
          {t('Agora não')}
        </button>
      </section>
    </div>
  )
}
