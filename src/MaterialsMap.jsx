import { useState } from 'react'
import { WZ_FORTS, WZ_MAP_RATIO, WZ_MATERIALS, WZ_ONLY_INSIDE, WZ_WALLS } from './wzMaterials.js'

function MatIcon({ mat, size }) {
  if (mat.icon) return <img src={mat.icon} alt="" width={size} height={size} loading="lazy" />
  return (
    <span className="mm-icon-fallback" style={{ width: size, height: size }} aria-hidden="true">
      B
    </span>
  )
}

/**
 * Mapa da zona de guerra. Sem material escolhido, cada local aparece só como um ponto colorido;
 * ao escolher um material, o mapa mostra apenas ele (área + ícones) e esconde o resto.
 */
export default function MaterialsMap() {
  const [selected, setSelected] = useState(null)
  const toggle = (id) => setSelected((cur) => (cur === id ? null : id))
  const current = WZ_MATERIALS.find((m) => m.id === selected)

  return (
    <section className="mm">
      <h2 className="crafting-title">Onde coletar na zona de guerra</h2>

      <div className="mm-picker" role="group" aria-label="Materiais">
        {WZ_MATERIALS.map((m) => (
          <button
            key={m.id}
            type="button"
            className={`mm-pick ${selected === m.id ? 'on' : ''}`}
            style={{ '--mat': m.color }}
            aria-pressed={selected === m.id}
            onClick={() => toggle(m.id)}
          >
            <MatIcon mat={m} size={26} />
            <span className="mm-pick-name">{m.name}</span>
            <span className="mm-pick-count">{m.spots.length}</span>
          </button>
        ))}
      </div>

      <div className="mm-status">
        {current ? (
          <>
            <span className="mm-status-dot" style={{ '--mat': current.color }} />
            <span>
              <b>{current.name}</b> · {current.spots.length} {current.spots.length > 1 ? 'locais' : 'local'}
            </span>
            <button type="button" className="mm-clear" onClick={() => setSelected(null)}>
              Ver todos
            </button>
          </>
        ) : (
          <span>Escolha um material para ver só ele no mapa.</span>
        )}
      </div>

      <div className={`mm-map ${current ? 'focus' : ''}`} style={{ aspectRatio: WZ_MAP_RATIO }}>
        <img className="mm-base" src="./wz-materiais/mapa.jpg" alt="Mapa da zona de guerra de Regnum" />
        <svg className="mm-walls" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {Object.entries(WZ_WALLS).map(([r, [[x1, y1], [x2, y2]]]) => (
            <g key={r}>
              <line x1={x1} y1={y1} x2={x2} y2={y2} className="mm-wall-bg" />
              <line x1={x1} y1={y1} x2={x2} y2={y2} className="mm-wall" />
            </g>
          ))}
        </svg>
        <span className="mm-realm alsius" style={{ left: '2%', top: '13%' }}>Alsius</span>
        <span className="mm-realm ignis" style={{ left: '72%', top: '14%' }}>Ignis</span>
        <span className="mm-realm syrtis" style={{ left: '2%', top: '84%' }}>Syrtis</span>
        {WZ_FORTS.map((f) => (
          <span key={f.n} className={`mm-fort ${f.realm}`} style={{ left: `${f.at[0]}%`, top: `${f.at[1]}%` }}>
            <span className="mm-fort-num">{f.n}</span>
            {f.name && <span className="mm-fort-name">{f.name}</span>}
          </span>
        ))}
        {current && (
          <img
            key={current.id}
            className="mm-layer"
            src={current.overlay}
            alt=""
            style={{
              left: `${current.bbox[0]}%`,
              top: `${current.bbox[1]}%`,
              width: `${current.bbox[2]}%`,
              height: `${current.bbox[3]}%`,
            }}
          />
        )}
        {current
          ? current.spots.map(([x, y], i) => (
              <span
                key={`${current.id}-${i}`}
                className="mm-pin"
                style={{ left: `${x}%`, top: `${y}%`, '--mat': current.color }}
                title={`${current.name} (${current.game})`}
              >
                <MatIcon mat={current} size={22} />
              </span>
            ))
          : WZ_MATERIALS.flatMap((m) =>
              m.spots.map(([x, y], i) => (
                <button
                  key={`${m.id}-${i}`}
                  type="button"
                  className="mm-dot"
                  style={{ left: `${x}%`, top: `${y}%`, '--mat': m.color }}
                  aria-label={m.name}
                  title={m.name}
                  onClick={() => setSelected(m.id)}
                />
              )),
            )}
      </div>

      <p className="mm-note">Só dentro dos reinos: {WZ_ONLY_INSIDE.join(', ')}. Mapa base: REDO.</p>
    </section>
  )
}
