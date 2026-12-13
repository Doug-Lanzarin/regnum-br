import { useState } from 'react'
import { t } from './i18n.js'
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
 * Mapa da zona de guerra. Sem material escolhido, mostra todos (áreas + ícones);
 * ao escolher um material, o mapa mostra apenas ele e esconde o resto.
 */
export default function MaterialsMap() {
  const [selected, setSelected] = useState(null)
  const toggle = (id) => setSelected((cur) => (cur === id ? null : id))
  const current = WZ_MATERIALS.find((m) => m.id === selected)

  return (
    <section className="mm">
      <h2 className="crafting-title">{t('Onde coletar na zona de guerra')}</h2>

      <div className="mm-picker" role="group" aria-label={t('Materiais')}>
        {WZ_MATERIALS.map((m) => (
          <button
            key={m.id}
            type="button"
            className={`mm-pick ${selected === m.id ? 'on' : ''}`}
            style={{ '--mat': m.color }}
            aria-pressed={selected === m.id}
            onClick={() => toggle(m.id)}
          >
            <MatIcon mat={m} size={22} />
            <span className="mm-pick-name">{t(m.name)}</span>
            <span className="mm-pick-count">{m.spots.length}</span>
          </button>
        ))}
      </div>

      <div className="mm-status">
        {current ? (
          <>
            <span className="mm-status-dot" style={{ '--mat': current.color }} />
            <span>
              <b>{t(current.name)}</b> · {current.spots.length > 1 ? t('{n} locais', { n: current.spots.length }) : t('1 local')}
            </span>
            <button type="button" className="mm-clear" onClick={() => setSelected(null)}>
              {t('Ver todos')}
            </button>
          </>
        ) : (
          <span>{t('Escolha um material para ver só ele no mapa.')}</span>
        )}
      </div>

      <div className={`mm-map ${current ? 'focus' : ''}`} style={{ aspectRatio: WZ_MAP_RATIO }}>
        <img className="mm-base" src="./wz-materiais/mapa.jpg" alt={t('Mapa da zona de guerra de Regnum')} />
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
        {WZ_MATERIALS.filter((m) => !current || m.id === current.id).map((m) => (
          <img
            key={m.id}
            className="mm-layer"
            src={m.overlay}
            alt=""
            style={{ left: `${m.bbox[0]}%`, top: `${m.bbox[1]}%`, width: `${m.bbox[2]}%`, height: `${m.bbox[3]}%` }}
          />
        ))}
        {WZ_MATERIALS.filter((m) => !current || m.id === current.id).flatMap((m) =>
          m.spots.map(([x, y], i) => (
            <button
              key={`${m.id}-${i}`}
              type="button"
              className={`mm-pin ${current ? 'active' : ''}`}
              style={{ left: `${x}%`, top: `${y}%`, '--mat': m.color }}
              aria-label={t(m.name)}
              title={`${t(m.name)} (${m.game})`}
              onClick={() => toggle(m.id)}
            >
              <MatIcon mat={m} size={22} />
            </button>
          )),
        )}
      </div>

      <p className="mm-note">{t('Só dentro dos reinos: {x}. Mapa base: REDO.', { x: WZ_ONLY_INSIDE.map((x) => t(x)).join(', ') })}</p>
    </section>
  )
}
