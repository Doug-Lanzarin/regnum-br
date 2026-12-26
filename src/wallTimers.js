// Regras das Grandes Muralhas por balanço (usadas pela aba de estratégia).
// vulnerar com castelo + 1 forte (one) ou + 2 fortes (two); tempo aberta (open) e capturada (hold).

const MIN = 60_000

export function wallRules(tier) {
  if (tier === 4) return { one: 4 * MIN, two: 1 * MIN, open: 45 * MIN, hold: 45 * MIN }
  if (tier === 3) return { one: 15 * MIN, two: 5 * MIN, open: 45 * MIN, hold: 45 * MIN }
  return { one: 15 * MIN, two: 5 * MIN, open: 30 * MIN, hold: 30 * MIN }
}
