import { useMemo, useState } from 'react'
import { CHAINS, calculate, formatTotalTime } from './craftCalc.js'
import { t, LOCALE } from './i18n.js'

const fmt = (n) => n.toLocaleString(LOCALE)

function Mat({ m }) {
  return (
    <li>
      {m.icon ? (
        <img src={m.icon} alt="" width="28" height="28" loading="lazy" />
      ) : (
        <span className="calc-noicon" aria-hidden="true">
          {m.name.charAt(0)}
        </span>
      )}
      <span className="calc-mat-name">{t(m.name)}</span>
      <strong>{fmt(m.qty)}</strong>
    </li>
  )
}

/** Calculadora: material atual da armadura → Xymerald, em materiais brutos */
export default function CraftCalculator() {
  const [chainId, setChainId] = useState('metal')
  const [from, setFrom] = useState(0)
  const [pieces, setPieces] = useState(1)
  const [withFailures, setWithFailures] = useState(false)
  const chain = CHAINS.find((c) => c.id === chainId)
  const qty = Math.max(1, Math.min(99, Number(pieces) || 1))

  const result = useMemo(() => calculate(chainId, from, qty, withFailures), [chainId, from, qty, withFailures])
  const last = chain.tiers.length - 1

  return (
    <section className="calc open">
      <div className="calc-body">
            <div className="calc-field">
              <span className="calc-label">{t('Tipo da armadura')}</span>
              <div className="calc-chips" role="group" aria-label={t('Tipo da armadura')}>
                {CHAINS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className={`calc-chip ${c.id === chainId ? 'on' : ''}`}
                    aria-pressed={c.id === chainId}
                    onClick={() => {
                      setChainId(c.id)
                      setFrom(0)
                    }}
                  >
                    {t(c.label)}
                  </button>
                ))}
              </div>
            </div>

            <div className="calc-field">
              <span className="calc-label">{t('Material atual')}</span>
              <div className="calc-chips" role="group" aria-label={t('Material atual')}>
                {chain.tiers.slice(0, last).map((tier, i) => (
                  <button
                    key={tier}
                    type="button"
                    className={`calc-chip ${i === from ? 'on' : ''}`}
                    aria-pressed={i === from}
                    onClick={() => setFrom(i)}
                  >
                    {t(tier)}
                  </button>
                ))}
              </div>
            </div>

            <div className="calc-row">
              <label className="calc-field calc-pieces">
                <span className="calc-label">{t('Quantidade de peças')}</span>
                <span className="calc-stepper">
                  <button type="button" aria-label={t('Menos')} onClick={() => setPieces(Math.max(1, qty - 1))}>
                    −
                  </button>
                  <input
                    type="number"
                    inputMode="numeric"
                    min="1"
                    max="99"
                    value={pieces}
                    onChange={(e) => setPieces(e.target.value)}
                    onBlur={() => setPieces(qty)}
                  />
                  <button type="button" aria-label={t('Mais')} onClick={() => setPieces(Math.min(99, qty + 1))}>
                    +
                  </button>
                </span>
              </label>
              <label className="calc-check">
                <input type="checkbox" checked={withFailures} onChange={(e) => setWithFailures(e.target.checked)} />
                <span>{t('Considerar chance de falha (média)')}</span>
              </label>
            </div>

            <div className="calc-path">
              {chain.tiers.slice(from).map((tier, i, arr) => (
                <span key={tier} className={i === arr.length - 1 ? 'goal' : ''}>
                  {t(tier)}
                  {i < arr.length - 1 && <b aria-hidden="true">›</b>}
                </span>
              ))}
            </div>

            <div className="calc-time">
              <div className="calc-time-main">
                <span className="calc-label">{t('Tempo total de crafting')}</span>
                <strong>{formatTotalTime(result.time.total)}</strong>
              </div>
              <dl>
                <div>
                  <dt>{t('Aprimoramentos')}</dt>
                  <dd>{formatTotalTime(result.time.upgrades)}</dd>
                </div>
                <div>
                  <dt>{t('Itens intermediários')}</dt>
                  <dd>{formatTotalTime(result.time.crafts)}</dd>
                </div>
              </dl>
            </div>

            <div className="calc-result">
              <h3 className="calc-label">{t('Materiais brutos no total')}</h3>
              <ul className="calc-list">
                {result.raw.map((m) => (
                  <Mat key={m.name} m={m} />
                ))}
              </ul>
            </div>

            <details className="calc-details">
              <summary>{t('Ver itens intermediários para craftar')}</summary>
              <ul className="calc-list small">
                {result.crafts.map((m) => (
                  <Mat key={m.name} m={m} />
                ))}
              </ul>
              <p className="calc-note">
                {t('Aprimoramentos')}: {result.steps.map((s) => `${t(s.name)} (${s.chance}%)`).join(' · ')}
              </p>
            </details>

            <p className="calc-note">
              {withFailures
                ? t('Com a chance de falha, os valores são a média esperada de tentativas.')
                : t('Valores considerando que todos os crafts dão certo.')}
            </p>
      </div>
    </section>
  )
}
