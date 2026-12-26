// Quest de Natal: acompanhar o Funcionário da ExpressOrc.
// Depois do chamado ele leva 5 min para sair da paliçada e mais 8 min para chegar ao destino
// (13 min de percurso). Ao chegar, o orc renasce 47 min depois: um chamado a cada 60 min.

const MIN = 60_000
export const ORC_LEAVE = 5 * MIN
export const ORC_TRAVEL = 8 * MIN
export const ORC_RESPAWN = 47 * MIN
export const ORC_CYCLE = ORC_LEAVE + ORC_TRAVEL + ORC_RESPAWN

// Horário de referência de um chamado (UTC), informado no jogo em 26/12 (o "Começa em" passou de 30 para 29 min às 02:55:37 UTC).
export const ORC_ANCHOR = Date.parse('2026-12-26T03:25:37Z')

/** Chamado em andamento (ou o último) e o que ele está fazendo agora */
export function orcStatus(now, anchor = ORC_ANCHOR) {
  const k = Math.floor((now - anchor) / ORC_CYCLE)
  const callAt = anchor + k * ORC_CYCLE
  const leaveAt = callAt + ORC_LEAVE
  const arriveAt = leaveAt + ORC_TRAVEL
  const nextCall = callAt + ORC_CYCLE
  if (now < leaveAt) return { phase: 'saindo', callAt, leaveAt, arriveAt, nextCall, target: leaveAt }
  if (now < arriveAt) return { phase: 'caminho', callAt, leaveAt, arriveAt, nextCall, target: arriveAt }
  return { phase: 'aguardando', callAt, leaveAt, arriveAt, nextCall, target: nextCall }
}

/** Próximos `n` chamados a partir de agora (inclui o atual se ainda não chegou) */
export function orcNextCalls(now, n = 3, anchor = ORC_ANCHOR) {
  const s = orcStatus(now, anchor)
  const first = s.phase === 'aguardando' ? s.nextCall : s.callAt
  return Array.from({ length: n }, (_, i) => first + i * ORC_CYCLE)
}
