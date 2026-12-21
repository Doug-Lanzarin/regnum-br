// Histórico compacto das trocas de fortes, usado pela API (/api/warlog?hist) e pelos gráficos.
// Linha: [segundos, fortId, novo dono, dono anterior (-1 = nenhum), invasão 0/1]
export const HIST_DAYS = 35
const HIST_MAX = 20_000
export const REALM_KEYS = ['alsius', 'ignis', 'syrtis']
export const REALM_IDX = { alsius: 0, ignis: 1, syrtis: 2 }

/** troca de forte do log do monitor -> linha compacta (ou null se não for troca de forte) */
export function compactFort(e) {
  if (e?.type !== 'fort' || !Number.isInteger(e.fortId)) return null
  const at = Date.parse(e.at ?? '') || (e.date ?? 0) * 1000
  const owner = REALM_IDX[e.owner]
  const prev = REALM_IDX[e.previousOwner]
  if (!at || owner === undefined) return null
  return [Math.round(at / 1000), e.fortId, owner, prev ?? -1, e.invasion ? 1 : 0]
}

/** junta as trocas novas ao histórico salvo; devolve null quando nada mudou */
export function mergeHistory(hist, eventsLog, nowMs = Date.now()) {
  const base = hist && Array.isArray(hist.f) ? hist : { since: null, f: [] }
  const seen = new Set(base.f.map((r) => `${r[0]}|${r[1]}|${r[2]}`))
  const fresh = []
  for (const e of eventsLog ?? []) {
    const r = compactFort(e)
    if (!r) continue
    const k = `${r[0]}|${r[1]}|${r[2]}`
    if (seen.has(k)) continue
    seen.add(k)
    fresh.push(r)
  }
  if (!fresh.length && base.since) return null
  const cut = Math.round(nowMs / 1000) - HIST_DAYS * 86400
  const f = [...base.f, ...fresh].filter((r) => r[0] >= cut).sort((a, b) => a[0] - b[0]).slice(-HIST_MAX)
  const since = Math.max(base.since ?? f[0]?.[0] ?? Math.round(nowMs / 1000), cut)
  return { since, f }
}
