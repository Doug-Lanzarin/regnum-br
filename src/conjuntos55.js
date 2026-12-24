// Conjuntos Thorkul, Daen-Rha e Evendim (armaduras de crafting, nível 55).
// Transcritos dos prints do jogo (janela de Crafting + atributos de cada peça).
// A classe de cada peça veio da ordem dos prints: a receita aparece logo antes dos atributos.
// resist = [cortante, perfurante, esmagador, fogo, gelo, eletricidade]

const icon = (id) => `./conjuntos55/${id}.png`
const COIN = './magnanita/moeda-w.png'
const CRAFT_ICON = (id) => `./crafting/${id}.png`

const N = 'Normal'
const B = 'Boa'
const R = 'Ruim'
const MR = 'Muito ruim'
const E = 'Excelente'

// Materiais comuns
const TECIDO = { name: 'Tecido de algodão fino', icon: CRAFT_ICON('tecido-de-algodao-fino') }
const ENCH = { name: 'Enchantment', icon: CRAFT_ICON('enchantment') }
const BARRA = { name: 'Barra de aço fino', icon: CRAFT_ICON('barra-de-aco-fino') }

// Materiais de cada chefe, na ordem em que aparecem na receita:
// [essência, material A, material B, material C, material D]
const m = (id, name) => ({ name, icon: icon(id) })
const BOSS_MATS = {
  thorkul: {
    essencia: m('essencia-putrida-thorkul', 'Essência pútrida de Thorkul'),
    a: m('ponto-espinho-thorkul', 'Ponto de espinho de Thorkul'),
    b: m('musculo-coracao-thorkul', 'Músculo do coração de Thorkul'),
    c: m('pele-grossa-thorkul', 'Pele grossa de Thorkul'),
    d: m('presa-afiada-thorkul', 'Presa afiada de Thorkul'),
  },
  'daen-rha': {
    essencia: m('essencia-fervente-daen-rha', 'Essência fervente de Daen-Rha'),
    a: m('antigos-tecidos-daen-rha', 'Antigos tecidos de Daen-Rha'),
    b: m('runa-invocacao-daen-rha', 'Runa de invocação de Daen-Rha'),
    c: m('fragmento-escudo-daen-rha', 'Fragmento do escudo de Daen-Rha'),
    d: m('faixa-ritualistica-daen-rha', 'Faixa ritualística de Daen-Rha'),
  },
  evendim: {
    essencia: m('essencia-magica-evendim', 'Essência mágica de Evendim'),
    a: m('trapos-inscritos-evendim', 'Trapos inscritos de Evendim'),
    b: m('antiga-gema-evendim', 'Antiga gema de Evendim'),
    c: m('fragmento-armadura-evendim', 'Fragmento da armadura de Evendim'),
    d: m('osso-espectral-evendim', 'Osso espectral de Evendim'),
  },
}

const MIN = 60
const H = 3600
// Receita por tipo de peça (igual nos três conjuntos; só mudam os materiais do chefe)
// q = [essência, tecido, A, enchantment, B, barra, C, D]
const RECIPES = {
  manoplas: { time: 50 * MIN, cost: 10000, q: [1, 6, 12, 6, 1, 3, 30, 2] },
  ombreiras: { time: H + 3 * MIN + 20, cost: 13000, q: [1, 6, 13, 6, 1, 3, 35, 3] },
  calcas: { time: H + 3 * MIN + 20, cost: 17000, q: [1, 8, 20, 6, 2, 4, 45, 4] },
  capacete: { time: H + 35 * MIN, cost: 23000, q: [1, 8, 20, 8, 3, 7, 60, 4] },
  peitoral: { time: H + 53 * MIN + 20, cost: 27000, q: [1, 8, 25, 8, 3, 8, 70, 5] },
  bracelete: { time: H + 20 * MIN, cost: 15000, q: [1, 6, 15, 8, 1, 4, 40, 3] },
  luvas: { time: H + 20 * MIN, cost: 19000, q: [1, 8, 20, 8, 2, 4, 55, 4] },
  chapeu: { time: H + 43 * MIN + 20, cost: 26000, q: [1, 8, 25, 10, 3, 8, 65, 5] },
  tunica: { time: 2 * H, cost: 30000, q: [1, 10, 30, 10, 4, 6, 80, 6] },
}

function craftFor(set, slot) {
  const bm = BOSS_MATS[set]
  if (slot === 'escudo') {
    // escudo não leva tecido, e a ordem da lista é outra
    return {
      chance: 80,
      time: H + 3 * MIN + 20,
      level: 9,
      collapsible: true,
      materials: [
        { ...ENCH, qty: 6 },
        { ...bm.d, qty: 4 },
        { ...bm.c, qty: 45 },
        { ...bm.essencia, qty: 1 },
        { ...BARRA, qty: 10 },
        { ...bm.a, qty: 20 },
        { ...bm.b, qty: 2 },
      ],
      costs: [{ coin: COIN, value: 17000 }],
    }
  }
  const r = RECIPES[slot]
  const order = [bm.essencia, TECIDO, bm.a, ENCH, bm.b, BARRA, bm.c, bm.d]
  return {
    chance: 80,
    time: r.time,
    level: 9,
    collapsible: true,
    materials: order.map((mat, i) => ({ ...mat, qty: r.q[i] })),
    costs: [{ coin: COIN, value: r.cost }],
  }
}

const SLOT = {
  capacete: ['Capacete', 'Capacetes', 'Aço Tratado'],
  ombreiras: ['Ombreiras', 'Ombreiras', 'Aço Tratado'],
  peitoral: ['Peitoral', 'Peitorais', 'Aço Tratado'],
  manoplas: ['Manoplas', 'Manoplas', 'Aço Tratado'],
  calcas: ['Calças', 'Calças', 'Aço Tratado'],
  escudo: ['Escudo', 'Escudos', 'Aço Tratado'],
  chapeu: ['Chapéu', 'Chapéus', 'Tecido Tratado'],
  bracelete: ['Bracelete', 'Braceletes', 'Tecido Tratado'],
  luvas: ['Luvas', 'Luvas', 'Tecido Tratado'],
  tunica: ['Túnica', 'Túnicas', 'Tecido Tratado'],
}

const SUB = (n) => `Atributo de subclasse +${n}`
const ATQ = (n) => `Velocidade de ataque +${n}%`
const EVO = (n) => `Velocidade de evocação +${n}%`
const MEL = (n) => `Dano corpo a corpo recebido -${n}%`

/**
 * Peça: (conjunto, nome do conjunto, resistências) → (classe, peça, peso, nível do item, bônus, opções)
 */
const setPiece = (set, setName, resist) => (cls, slot, weight, itemLevel, bonus, opts = {}) => {
  const [base, category, material] = SLOT[slot]
  const cloth = material === 'Tecido Tratado'
  const upgrades = slot === 'escudo' ? 0 : slot === 'bracelete' ? 1 : slot === 'tunica' ? 5 : 2
  return {
    id: `${set}-${cls.toLowerCase()}-${slot}`,
    name: `${base} de ${setName} de ${material} (Alta)`,
    icon: icon(`${set}-${cls.toLowerCase()}-${slot}`),
    armor: opts.armor ?? (cloth ? '240 (+7)' : '240 (+9)'),
    resist: opts.resist ?? resist,
    category,
    durability: cloth ? '178/178' : '194/194',
    weight,
    itemLevel,
    requires: `${cls} Nível 55`,
    stats: bonus.map((text) => ({ text })),
    upgrades,
    rarity: 'Épico',
    craft: craftFor(set, slot),
  }
}

/** Peças do conjunto separadas por classe; o escudo fica no Guerreiro, na seção Cavaleiro */
function pieces(set, setName, resist, list) {
  const p = setPiece(set, setName, resist)
  const make = (cls, section) => (list[cls] ?? []).map((args) => ({ ...p(cls, ...args), section }))
  return {
    guerreiro: [...make('Guerreiro', 'Guerreiro'), ...make('Cavaleiro', 'Cavaleiro')],
    arqueiro: make('Arqueiro', 'Arqueiro'),
    mago: make('Feiticeiro', 'Mago'),
  }
}

const SHIELD = [['escudo', '8 Kg', 63, ['Chance de bloqueio +15']]]

const THORKUL = pieces('thorkul', 'Thorkul', [N, N, B, MR, E, R], {
  Guerreiro: [
    ['capacete', '5 Kg', 67, [SUB(3), ATQ(3), MEL(2)]],
    ['ombreiras', '5 Kg', 66, [SUB(2), MEL(2), ATQ(2)]],
    ['peitoral', '23 Kg', 67, [SUB(3), ATQ(3), MEL(2)]],
    ['manoplas', '5 Kg', 66, [SUB(2), ATQ(2), MEL(2)]],
    ['calcas', '16 Kg', 66, [SUB(2), MEL(2), ATQ(2)]],
  ],
  Arqueiro: [
    ['capacete', '5 Kg', 67, [SUB(3), EVO(3), MEL(2)]],
    ['ombreiras', '4 Kg', 66, [SUB(2), MEL(2), EVO(2)]],
    ['peitoral', '18 Kg', 67, [SUB(3), EVO(3), MEL(2)]],
    ['manoplas', '4 Kg', 66, [SUB(2), MEL(2), EVO(2)]],
    ['calcas', '13 Kg', 66, [SUB(2), MEL(2), EVO(2)]],
  ],
  Feiticeiro: [
    ['chapeu', '1 Kg', 65, [SUB(3), EVO(3), MEL(2)]],
    ['bracelete', '330 Grms', 64, [SUB(2), EVO(2), MEL(2)]],
    ['luvas', '220 Grms', 64, [SUB(2), EVO(2), MEL(2)]],
    ['tunica', '7 Kg', 68, [SUB(5), EVO(5), MEL(4)]],
  ],
  Cavaleiro: SHIELD,
})

const DAENRHA = pieces('daen-rha', 'Daen-Rha', [B, N, N, E, MR, R], {
  Guerreiro: [
    ['capacete', '5 Kg', 67, [SUB(3), ATQ(3), MEL(2)]],
    ['ombreiras', '5 Kg', 66, [SUB(2), MEL(2), ATQ(2)]],
    ['peitoral', '23 Kg', 67, [SUB(3), MEL(2), ATQ(3)]],
    ['manoplas', '5 Kg', 66, [SUB(2), ATQ(2), MEL(2)]],
    ['calcas', '16 Kg', 66, [SUB(2), ATQ(2), MEL(2)]],
  ],
  Arqueiro: [
    ['capacete', '4 Kg', 67, [SUB(3), MEL(2), EVO(3)]],
    ['ombreiras', '4 Kg', 66, [SUB(2), MEL(2), EVO(2)]],
    ['peitoral', '17 Kg', 67, [SUB(3), MEL(2), EVO(3)]],
    ['manoplas', '4 Kg', 66, [SUB(2), MEL(2), EVO(2)]],
    ['calcas', '13 Kg', 66, [SUB(2), MEL(2), EVO(2)]],
  ],
  Feiticeiro: [
    // no jogo o chapéu de Daen-Rha mostra 235 de armadura (os outros chapéus mostram 240)
    ['chapeu', '1 Kg', 64, [SUB(3), EVO(3), MEL(2)], { armor: '235 (+7)' }],
    ['bracelete', '330 Grms', 64, [SUB(2), EVO(2), MEL(2)]],
    ['luvas', '220 Grms', 64, [SUB(2), EVO(2), MEL(2)]],
    ['tunica', '7 Kg', 68, [SUB(5), EVO(5), MEL(4)]],
  ],
  Cavaleiro: SHIELD,
})

const EVENDIM = pieces('evendim', 'Evendim', [N, B, N, MR, R, E], {
  Guerreiro: [
    ['capacete', '5 Kg', 67, [SUB(3), ATQ(3), MEL(2)]],
    ['ombreiras', '5 Kg', 66, [SUB(2), MEL(2), ATQ(2)]],
    ['peitoral', '23 Kg', 67, [SUB(3), ATQ(3), MEL(2)]],
    // no jogo as manoplas de guerreiro mostram fogo "Ruim" (as outras peças mostram "Muito ruim")
    ['manoplas', '5 Kg', 66, [SUB(2), ATQ(2), MEL(2)], { resist: [N, B, N, R, R, E] }],
    ['calcas', '16 Kg', 66, [SUB(2), MEL(2), ATQ(2)]],
  ],
  Arqueiro: [
    ['capacete', '4 Kg', 67, [SUB(3), MEL(2), EVO(3)]],
    ['ombreiras', '4 Kg', 66, [SUB(2), MEL(2), EVO(2)]],
    ['peitoral', '18 Kg', 67, [SUB(3), MEL(2), EVO(3)]],
    ['manoplas', '4 Kg', 66, [SUB(2), MEL(2), EVO(2)]],
    ['calcas', '12 Kg', 66, [SUB(2), MEL(2), EVO(2)]],
  ],
  Feiticeiro: [
    ['chapeu', '1 Kg', 65, [SUB(3), EVO(3), MEL(2)]],
    ['bracelete', '330 Grms', 64, [SUB(2), EVO(2), MEL(2)]],
    ['luvas', '220 Grms', 64, [SUB(2), EVO(2), MEL(2)]],
    ['tunica', '7 Kg', 68, [SUB(5), EVO(5), MEL(4)]],
  ],
  Cavaleiro: SHIELD,
})

// Flechas de cada chefe (mesma receita; muda o nome, o dano elemental e os materiais do chefe)
function arrows(set, name, damage) {
  const bm = BOSS_MATS[set]
  return {
    id: `${set}-arqueiro-flechas`,
    name,
    icon: icon(`${set}-flechas`),
    damage: { parts: damage },
    category: 'Flechas',
    weight: '2 Grms',
    itemLevel: 61,
    requires: 'Arqueiro Nível 55',
    stats: [{ text: 'Chance de crítico +25%' }, { text: 'Velocidade de ataque +5%' }],
    rarity: 'Épico',
    section: 'Flechas',
    craft: {
      chance: 80,
      time: H + 3 * MIN + 20,
      level: 9,
      collapsible: true,
      materials: [
        { ...bm.essencia, qty: 1 },
        { name: 'Hardened wood plank', icon: CRAFT_ICON('hardened-wood-plank'), qty: 4 },
        { ...bm.a, qty: 20 },
        { ...ENCH, qty: 6 },
        { ...bm.b, qty: 2 },
        { ...BARRA, qty: 6 },
        { ...bm.c, qty: 45 },
        { ...bm.d, qty: 4 },
      ],
      costs: [{ coin: COIN, value: 17000 }],
    },
  }
}
THORKUL.arqueiro.push(arrows('thorkul', 'Flechas de Thorkul de Aço Tratado (Alta)', [['perfurante', '45-60'], ['gelo', '6-9']]))
DAENRHA.arqueiro.push(arrows('daen-rha', 'Ritual shard de Aço Tratado (Alta)', [['cortante', '45-60'], ['fogo', '6-9']]))
// no jogo esta aparece como "(Master)", não "(Alta)"
EVENDIM.arqueiro.push(arrows('evendim', 'Garra da morte de Evendim de Aço Tratado (Master)', [['perfurante', '45-60'], ['eletrico', '6-9']]))

const CLASSES = [
  ['guerreiro', 'Guerreiro', '#ff8a5c'],
  ['arqueiro', 'Arqueiro', '#7bd389'],
  ['mago', 'Mago', '#8fb8ff'],
]
const byClass = (sets) => CLASSES.map(([id, label, color]) => ({ id, label, color, items: sets[id] }))

/** Armaduras épicas por chefe (mesmas chaves de epicWeapons/epicJewels), cada uma com submenu por classe */
export const EPIC_ARMORS = { daenrha: byClass(DAENRHA), evendim: byClass(EVENDIM), thorkul: byClass(THORKUL) }
