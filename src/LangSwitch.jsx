import { LANG, LANGS, setLang, t } from './i18n.js'

/** Escolha de idioma: PT · EN · ES (fica salva no navegador) */
export default function LangSwitch() {
  return (
    <div className="lang-switch" role="group" aria-label={t('Idioma')}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="8.5" />
        <path d="M3.5 12h17M12 3.5c2.4 2.4 3.5 5.3 3.5 8.5s-1.1 6.1-3.5 8.5c-2.4-2.4-3.5-5.3-3.5-8.5s1.1-6.1 3.5-8.5z" />
      </svg>
      {LANGS.map((l) => (
        <button
          key={l.id}
          type="button"
          lang={l.id}
          title={l.name}
          aria-label={l.name}
          aria-pressed={l.id === LANG}
          className={l.id === LANG ? 'on' : ''}
          onClick={() => l.id !== LANG && setLang(l.id)}
        >
          {l.label}
        </button>
      ))}
    </div>
  )
}
