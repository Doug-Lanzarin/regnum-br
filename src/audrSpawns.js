// Locais onde o Audr pode aparecer (mapa de REDO), em fração da largura/altura de ./audr/mapa.jpg.
// Os pontos foram tirados da imagem ./audr/locais.webp, que tem o mesmo enquadramento do mapa.
export const AUDR_SPAWNS = [
  [0.5078, 0.0119],
  [0.4221, 0.0235],
  [0.3811, 0.0333],
  [0.4961, 0.0351],
  [0.5317, 0.0488],
  [0.6264, 0.1400],
  [0.5826, 0.1642],
  [0.6710, 0.2035],
  [0.2809, 0.2151],
  [0.3263, 0.2295],
  [0.3056, 0.2800],
  [0.4370, 0.3214],
  [0.7981, 0.3575],
  [0.1088, 0.3593],
  [0.7840, 0.4070],
  [0.7433, 0.4302],
  [0.0309, 0.4351],
  [0.2191, 0.4351],
  [0.2164, 0.4681],
  [0.3165, 0.4747],
  [0.6049, 0.4933],
  [0.2809, 0.5151],
  [0.0806, 0.5389],
  [0.9566, 0.5512],
  [0.1072, 0.5530],
  [0.7836, 0.6102], // corrigido pelo jogo (antes 0.7488, 0.6046, como estava em locais.webp)
  [0.1976, 0.6098],
  [0.7684, 0.6379],
  [0.5188, 0.6688],
  [0.2770, 0.6702],
  [0.7801, 0.6723],
  [0.7210, 0.7453],
  [0.6498, 0.7761],
  [0.6416, 0.8263],
]

// pontos que foram corrigidos: marcações antigas no lugar errado aparecem no lugar certo
const MOVED = [[[0.7488, 0.6046], [0.7836, 0.6102]]]

/** Corrige uma marcação salva num ponto que mudou de lugar */
export function fixSpot(m) {
  if (!m) return m
  const hit = MOVED.find(([[ox, oy]]) => Math.abs(ox - m.x) < 1e-4 && Math.abs(oy - m.y) < 1e-4)
  return hit ? { ...m, x: hit[1][0], y: hit[1][1] } : m
}

/** Ponto de surgimento mais próximo de (x, y); `ratio` = largura / altura do mapa */
export function nearestSpawn(x, y, ratio) {
  let best = null
  let bestD = Infinity
  for (const [sx, sy] of AUDR_SPAWNS) {
    const d = ((sx - x) * ratio) ** 2 + (sy - y) ** 2
    if (d < bestD) {
      bestD = d
      best = { x: sx, y: sy }
    }
  }
  return best
}
