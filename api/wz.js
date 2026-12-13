// Função serverless da Vercel: lê a página oficial "War Status" do
// Champions of Regnum e devolve fortes, gemas e relíquias em JSON.
// O navegador não consegue ler essa página direto (o site não envia
// cabeçalho CORS), por isso a leitura acontece aqui no servidor.
// A imagem do mapa (gen_map.jpg) é carregada direto do site oficial.

import { readWarlog } from './warlog.js'
import { cached, apiHeaders } from './_guard.js'

// Dados do monitor do dono do site valem enquanto ele estiver ligado (sinal de vida a cada 5 min)
const MONITOR_FRESH_MS = 7 * 60_000

const OFFICIAL_URL = 'https://www.championsofregnum.com/index.php?l=1&sec=3'
const WORLDS = ['ra']
const REALMS = ['Alsius', 'Ignis', 'Syrtis']
const GEM_OWNER = { 0: null, 1: 'Ignis', 2: 'Alsius', 3: 'Syrtis' }

const realmName = (lower) => REALMS.find((r) => r.toLowerCase() === String(lower).toLowerCase()) ?? null

function realmBlocks(html) {
  const marker = '<div class="war-status-realm">'
  const starts = []
  for (let i = html.indexOf(marker); i !== -1; i = html.indexOf(marker, i + 1)) starts.push(i)
  return starts.map((start, i) => html.slice(start, starts[i + 1] ?? start + 8000))
}

function parseUpdated(html) {
  const m = html.match(/Latest update:\s*(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}:\d{2})\s*\(GMT([+-]\d+)\)/)
  if (!m) return null
  const [, date, time, offset] = m
  const sign = offset.startsWith('-') ? '-' : '+'
  const hours = String(Math.abs(Number(offset))).padStart(2, '0')
  const ms = Date.parse(`${date}T${time}${sign}${hours}:00`)
  return Number.isNaN(ms) ? null : ms
}

export function parseWarStatus(html) {
  const realms = []
  for (const block of realmBlocks(html)) {
    const realm = realmName(block.match(/Realm of (\w+)</)?.[1])
    if (!realm) continue

    const gems = [...block.matchAll(/gem_(\d)\.png/g)].slice(0, 6).map((m) => GEM_OWNER[m[1]] ?? null)
    const relics = [...block.matchAll(/title="([^"]+?) relic located at ([^"]+)"/g)].map((m) => ({
      name: m[1],
      location: m[2],
    }))
    const owners = [...block.matchAll(/keep_(\w+)\.gif/g)].map((m) => realmName(m[1]))
    const forts = [...block.matchAll(/war-status-bulding-name">([^<]+)</g)].map((m, i) => {
      const full = m[1].trim()
      const num = Number(full.match(/\((\d+)\)\s*$/)?.[1]) || null
      const name = full.replace(/\s*\(\d+\)\s*$/, '')
      const owner = owners[i] ?? realm
      return {
        number: num,
        name,
        kind: name.includes('Castle') ? 'castle' : name.startsWith('Great Wall') ? 'wall' : 'fort',
        home: realm,
        owner,
        captured: owner !== realm,
      }
    })

    realms.push({ realm, gems, relics, forts })
  }
  return { realms, updated: parseUpdated(html) }
}

/** Converte o estado do monitor (wstatus.json) para o mesmo formato do parser da página oficial */
export function fromMonitor(status) {
  const cap = (r) => realmName(r)
  const forts = Array.isArray(status?.forts) ? status.forts : []
  const gems = Array.isArray(status?.gems) ? status.gems : []
  const relics = Array.isArray(status?.relics) ? status.relics : []
  const realms = REALMS.map((realm) => {
    const key = realm.toLowerCase()
    return {
      realm,
      gems: gems
        .filter((g) => g.holder === key)
        .sort((a, b) => a.slot - b.slot)
        .slice(0, 6)
        .map((g) => (g.realm ? cap(g.realm) : null)),
      // relíquias fora do altar estão em trânsito e não aparecem em nenhum reino (igual ao site oficial)
      relics: relics
        .filter((r) => r.realm === key && r.status === 'altar')
        .map((r) => ({ name: r.name, location: r.name })),
      transit: relics.filter((r) => r.realm === key && r.status !== 'altar').map((r) => r.name),
      forts: forts
        .filter((f) => f.home === key)
        .map((f) => ({
          number: f.id ?? null,
          name: f.name,
          kind: f.type ?? 'fort',
          home: realm,
          owner: cap(f.owner) ?? realm,
          captured: Boolean(f.captured),
        })),
    }
  }).filter((r) => r.forts.length)
  const updated = Date.parse(status?.source?.updatedAt ?? '') || null
  return { realms, updated }
}

async function fromMonitorIfFresh() {
  try {
    const saved = await readWarlog()
    const status = saved?.status
    if (!status || status.source?.ok === false) return null
    const generated = Date.parse(status.generatedAt ?? '') || (status.generated ?? 0) * 1000
    if (Date.now() - generated > MONITOR_FRESH_MS) return null
    const data = fromMonitor(status)
    return data.realms.length === 3 ? data : null
  } catch {
    return null
  }
}

async function fromOfficial(w) {
  const upstream = await fetch(`${OFFICIAL_URL}&world=${w}`, {
    signal: AbortSignal.timeout(8000),
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; RegnumBossTimer/1.0)' },
  })
  if (!upstream.ok) throw new Error(`site oficial respondeu ${upstream.status}`)
  const data = parseWarStatus(await upstream.text())
  if (data.realms.length === 0) throw new Error('nenhum reino encontrado na página')
  return data
}

/**
 * Resultado guardado 30 s por instância: a URL do site usa "&t=" para furar o cache do navegador,
 * então sem isto um script em looping (trocando o t) faria o servidor ler o site oficial a cada pedido.
 */
const failedAt = new Map()
const load = (w) => {
  // site oficial fora do ar: espera 15 s antes de tentar de novo (não martela o site a cada pedido)
  if (Date.now() - (failedAt.get(w) ?? 0) < 15_000) return Promise.reject(new Error('falhou há pouco'))
  return cached(`wz:${w}`, 30_000, async () => {
    if (w === 'ra') {
      const data = await fromMonitorIfFresh()
      if (data) return { world: w, source: 'monitor', ...data }
    }
    try {
      return { world: w, source: 'oficial', ...(await fromOfficial(w)) }
    } catch (err) {
      failedAt.set(w, Date.now())
      throw err
    }
  })
}

export default async function handler(req, res) {
  apiHeaders(res)
  const send = (status, body, cache) => {
    res.statusCode = status
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    if (cache) res.setHeader('Cache-Control', cache)
    res.end(JSON.stringify(body))
  }

  if (req.method && req.method !== 'GET' && req.method !== 'HEAD') return send(405, { error: 'Método não suportado.' })

  const world = new URL(req.url, 'http://localhost').searchParams.get('world')
  const w = WORLDS.includes(world) ? world : 'ra'

  // 1º: o monitor (sem acessar o site oficial); 2º: a página oficial, se o monitor estiver desligado
  try {
    send(200, await load(w), 'public, max-age=0, s-maxage=30')
  } catch (err) {
    console.error('wz:', err)
    send(502, { error: 'Site oficial indisponível no momento.' }, 'no-store')
  }
}
