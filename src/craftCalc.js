// Calculadora de materiais: do material atual da armadura até Xymerald.
// Usa as receitas de src/crafting.js e "desmonta" tudo até os materiais brutos.

import { CRAFTING_GROUPS } from './crafting.js'

export const CHAINS = [
  {
    id: 'metal',
    label: 'Metal',
    tiers: ['Ferro', 'Aço', 'Aço Tratado', 'Aço-Liga', 'Xymerald'],
    steps: ['ferro-aco', 'aco-aco-tratado', 'aco-tratado-aco-liga', 'aco-liga-xymerald'],
  },
  {
    id: 'madeira',
    label: 'Madeira',
    tiers: ['Madeira Tratada', 'Madeira Endurecida', 'Fine hardened wood', 'Strengthened wood', 'Lâmina de Xymerald'],
    steps: ['madeira-tratada-endurecida', 'madeira-endurecida-fine-hardened', 'fine-hardened-strengthened', 'strengthened-lamina-xymerald'],
  },
  {
    id: 'tecido',
    label: 'Tecido',
    tiers: ['Pano', 'Tecido Tratado', 'Éter Trançado', 'Seda Real', 'Trançado de Xymerald'],
    steps: ['pano-tecido-tratado', 'tecido-tratado-eter-trancado', 'eter-trancado-seda-real', 'seda-real-trancado-xymerald'],
  },
]

const ALL = CRAFTING_GROUPS.flatMap((g) => g.recipes)
const UPGRADES = Object.fromEntries(ALL.map((r) => [r.id, r]))
// receitas base indexadas pelo nome do item produzido (ex.: "Coal", "Barra de aço")
const BASE = Object.fromEntries(
  CRAFTING_GROUPS.find((g) => g.id === 'receitas').recipes.map((r) => [r.name, r]),
)
// ícones de todos os materiais conhecidos
const ICONS = {}
for (const r of ALL) {
  if (r.icon) ICONS[r.name] ??= r.icon
  for (const m of r.materials) if (m.icon) ICONS[m.name] ??= m.icon
}

/**
 * Calcula o total para subir `pieces` peças da camada `from` até o fim da cadeia.
 * withFailures: divide pela chance de êxito (média de tentativas).
 */
export function calculate(chainId, from, pieces, withFailures) {
  const chain = CHAINS.find((c) => c.id === chainId)
  const stepIds = chain.steps.slice(from)
  const raw = new Map()
  const crafts = new Map()
  const factor = (r) => (withFailures ? 100 / r.chance : 1)
  let craftTime = 0
  let upgradeTime = 0

  const need = (name, qty) => {
    const recipe = BASE[name]
    if (!recipe) {
      raw.set(name, (raw.get(name) ?? 0) + qty)
      return
    }
    const times = qty * factor(recipe)
    crafts.set(name, (crafts.get(name) ?? 0) + times)
    craftTime += times * recipe.time
    for (const m of recipe.materials) need(m.name, m.qty * times)
  }

  const steps = stepIds.map((id) => {
    const r = UPGRADES[id]
    const times = pieces * factor(r)
    for (const m of r.materials) need(m.name, m.qty * times)
    upgradeTime += times * r.time
    return { id, name: r.name, chance: r.chance, times, time: r.time }
  })

  const list = (map) =>
    [...map.entries()]
      .map(([name, qty]) => ({ name, qty: Math.ceil(qty - 1e-9), icon: ICONS[name] }))
      .sort((a, b) => b.qty - a.qty)

  return {
    steps,
    raw: list(raw),
    crafts: list(crafts),
    time: { total: Math.round(craftTime + upgradeTime), crafts: Math.round(craftTime), upgrades: Math.round(upgradeTime) },
  }
}

/** 93780 → "1d 2h 3min" */
export function formatTotalTime(sec) {
  const d = Math.floor(sec / 86400)
  const h = Math.floor((sec % 86400) / 3600)
  const m = Math.round((sec % 3600) / 60)
  return [d && `${d}d`, h && `${h}h`, (m || (!d && !h)) && `${m}min`].filter(Boolean).join(' ')
}
