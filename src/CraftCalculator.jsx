import { useMemo, useState } from 'react'
import { CHAINS, calculate, formatTotalTime } from './craftCalc.js'

const fmt = (n) => n.toLocaleString('pt-BR')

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
      <span className="calc-mat-name">{m.name}</span>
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
              <span className="calc-label">Tipo da armadura</span>
              <div className="calc-chips" role="group" aria-label="Tipo da armadura">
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
                    {c.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="calc-field">
              <span className="calc-label">Material atual</span>
              <div className="calc-chips" role="group" aria-label="Material atual">
                {chain.tiers.slice(0, last).map((t, i) => (
                  <button
                    key={t}
                    type="button"
                    className={`calc-chip ${i === from ? 'on' : ''}`}
                    aria-pressed={i === from}
                    onClick={() => setFrom(i)}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>

            <div className="calc-row">
              <label className="calc-field calc-pieces">
                <span className="calc-label">Quantidade de peças</span>
                <span className="calc-stepper">
                  <button type="button" aria-label="Menos" onClick={() => setPieces(Math.max(1, qty - 1))}>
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
                  <button type="button" aria-label="Mais" onClick={() => setPieces(Math.min(99, qty + 1))}>
                    +
                  </button>
                </span>
              </label>
              <label className="calc-check">
                <input type="checkbox" checked={withFailures} onChange={(e) => setWithFailures(e.target.checked)} />
                <span>Considerar chance de falha (média)</span>
              </label>
            </div>

            <div className="calc-path">
              {chain.tiers.slice(from).map((t, i, arr) => (
                <span key={t} className={i === arr.length - 1 ? 'goal' : ''}>
                  {t}
                  {i < arr.length - 1 && <b aria-hidden="true">›</b>}
                </span>
              ))}
            </div>

            <div className="calc-time">
              <div className="calc-time-main">
                <span className="calc-label">Tempo total de crafting</span>
                <strong>{formatTotalTime(result.time.total)}</strong>
              </div>
              <dl>
                <div>
                  <dt>Aprimoramentos</dt>
                  <dd>{formatTotalTime(result.time.upgrades)}</dd>
                </div>
                <div>
                  <dt>Itens intermediários</dt>
                  <dd>{formatTotalTime(result.time.crafts)}</dd>
                </div>
              </dl>
            </div>

            <div className="calc-result">
              <h3 className="calc-label">Materiais brutos no total</h3>
              <ul className="calc-list">
                {result.raw.map((m) => (
                  <Mat key={m.name} m={m} />
                ))}
              </ul>
            </div>

            <details className="calc-details">
              <summary>Ver itens intermediários para craftar</summary>
              <ul className="calc-list small">
                {result.crafts.map((m) => (
                  <Mat key={m.name} m={m} />
                ))}
              </ul>
              <p className="calc-note">
                Aprimoramentos: {result.steps.map((s) => `${s.name} (${s.chance}%)`).join(' · ')}
              </p>
            </details>

            <p className="calc-note">
              {withFailures
                ? 'Com a chance de falha, os valores são a média esperada de tentativas.'
                : 'Valores considerando que todos os crafts dão certo.'}
            </p>
      </div>
    </section>
  )
}
