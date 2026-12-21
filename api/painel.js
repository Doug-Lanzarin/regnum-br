// Painel de administração do Audr (página + ações). Não é linkado em lugar nenhum do site.
// GET  → página HTML (login ou painel)
// POST → { action: login | logout | state | clear | ban | unban }
// Senha guardada só como hash scrypt; sessão em cookie HttpOnly, válida por 8 h.
// Bloqueios de IP são permanentes: só saem quando o admin clica em Desbloquear.
// Login: 5 erros por IP em 1 h bloqueiam novas tentativas desse IP por 1 h.

import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto'
import { kv, store } from './audr.js'
import { clientIp, ipKey, foreignOrigin, notBrowser, readJson, burst, forget } from './_guard.js'
import { readWarlog, readHistory, readHours } from './warlog.js'
import { buildStrategy } from '../src/strategy.js'
import { mergeWishes, SEED_WISHES } from '../src/balance.js'

const ADMIN_USER = 'doug'
// sal:hash (scrypt N=16384 r=8 p=1, 64 bytes). Pode ser trocado pela variável ADMIN_PASS_HASH na Vercel.
const PASS_HASH =
  process.env.ADMIN_PASS_HASH ||
  '6f0de8a6d87ccbb06455351b2ea482d6:beda40ce157ca9dd365739252412f96801c9bf1cc519206281804d09a99b8a811e7e58c1946234bd1ed4c39cc7f35d6ab3b54eef227b26e7f6a30a011736e1a5'
const SESSION_S = 8 * 3600
const MAX_FAILS = 5
const COOKIE = 'pnl'

const sha = (s) => createHash('sha256').update(s).digest('hex')
const sameText = (a, b) => {
  const x = Buffer.from(sha(String(a)))
  const y = Buffer.from(sha(String(b)))
  return timingSafeEqual(x, y)
}
function checkPassword(pass) {
  const [salt, hash] = PASS_HASH.split(':')
  const got = scryptSync(String(pass).slice(0, 512), salt, 64, { N: 16384, r: 8, p: 1 })
  return timingSafeEqual(got, Buffer.from(hash, 'hex'))
}

function readCookie(req, name) {
  const raw = String(req.headers?.cookie ?? '')
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=')
    if (k === name) return decodeURIComponent(v.join('='))
  }
  return null
}
const cookie = (value, maxAge) =>
  `${COOKIE}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Strict`

async function loggedIn(req) {
  const t = readCookie(req, COOKIE)
  if (!t || !/^[a-f0-9]{64}$/.test(t)) return false
  return Boolean(await kv.get(`pnl:sess:${sha(t)}`))
}

const parse = (raw) => (raw ? JSON.parse(raw) : null)

// Plano de ação do reino do dono (o status oficial não diz qual desejo foi feito:
// o último desejo WM é marcado aqui no painel)
const MY_REALM = 'syrtis'
const WM_KEY = `pnl:wm:${MY_REALM}`
const WM_TTL_S = 120 * 24 * 3600

async function strategy() {
  const [warlog, hist, hours30, wmRaw] = await Promise.all([readWarlog(), readHistory(), readHours(), kv.get(WM_KEY)])
  const lastWm = Number(wmRaw) || undefined
  const plan = buildStrategy({ warlog, hist, hours30, realm: MY_REALM, lastWm })
  const cut = Date.now() - 14 * 24 * 3600 * 1000
  plan.myWishes = mergeWishes(warlog?.wishes ?? [], SEED_WISHES)
    .filter((w) => w.realm === MY_REALM && w.at >= cut)
    .map((w) => w.at)
  plan.wmManual = Boolean(lastWm)
  const forts = warlog?.status?.forts ?? []
  const castle = forts.find((f) => f.home === MY_REALM && f.type === 'castle')
  if (castle) {
    plan.myWall = {
      castle: { name: castle.name, owner: castle.owner },
      forts: forts.filter((f) => f.home === MY_REALM && f.type === 'fort').map((f) => ({ name: f.name, owner: f.owner })),
    }
  }
  plan.generatedAt = warlog?.status?.generatedAt ?? null
  return plan
}

async function state() {
  return {
    mark: parse(await store.get()),
    bans: await store.bans(),
    log: await store.readLog(),
    persistent: store.persistent,
  }
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('X-Frame-Options', 'DENY')

  const json = (status, body) => {
    res.statusCode = status
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.end(JSON.stringify(body))
  }

  if (req.method === 'GET' || !req.method) {
    res.statusCode = 200
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    )
    return res.end(PAGE)
  }
  if (req.method !== 'POST') return json(405, { error: 'Método não suportado.' })
  if (foreignOrigin(req) || notBrowser(req)) return json(403, { error: 'Origem não permitida.' })
  if (!String(req.headers?.['content-type'] ?? '').includes('application/json')) return json(415, { error: 'JSON apenas.' })

  try {
    const body = await readJson(req, 2048).catch(() => ({}))
    const ip = ipKey(clientIp(req))
    if (!burst(`pnl:${ip}`, 20, 10_000)) return json(429, { error: 'Calma.' })

    if (body.action === 'login') {
      const failKey = `pnl:fail:${ip}`
      if (Number(await kv.get(failKey)) >= MAX_FAILS) {
        return json(429, { error: 'Muitas tentativas. Tente de novo mais tarde.' })
      }
      const okUser = sameText(String(body.user ?? '').trim().toLowerCase(), ADMIN_USER)
      const okPass = checkPassword(body.pass ?? '')
      if (!okUser || !okPass) {
        await kv.incr(failKey, 3600)
        await new Promise((r) => setTimeout(r, 600))
        return json(401, { error: 'Usuário ou senha incorretos.' })
      }
      await kv.del(failKey)
      const token = randomBytes(32).toString('hex')
      await kv.set(`pnl:sess:${sha(token)}`, JSON.stringify({ ip, at: Date.now() }), SESSION_S)
      res.setHeader('Set-Cookie', cookie(token, SESSION_S))
      return json(200, await state())
    }

    if (!(await loggedIn(req))) return json(401, { error: 'login' })

    switch (body.action) {
      case 'logout': {
        const t = readCookie(req, COOKIE)
        if (t) await kv.del(`pnl:sess:${sha(t)}`)
        res.setHeader('Set-Cookie', cookie('', 0))
        return json(200, { ok: true })
      }
      case 'state':
        return json(200, await state())
      case 'strategy':
        return json(200, await strategy())
      case 'wm': {
        const at = Number(body.at)
        if (!Number.isFinite(at) || at < Date.UTC(2025, 0, 1) || at > Date.now() + 60_000) return json(400, { error: 'Data inválida.' })
        await kv.set(WM_KEY, String(Math.round(at)), WM_TTL_S)
        return json(200, await strategy())
      }
      case 'clear':
        await store.clear()
        forget('audr:mark')
        return json(200, await state())
      case 'ban': {
        const raw = String(body.ip ?? '').trim().slice(0, 64)
        if (!/^[0-9a-f:.]+(\/64)?$/i.test(raw)) return json(400, { error: 'IP inválido.' })
        const target = ipKey(raw.replace(/::\/64$/, '::').replace(/\/64$/, ''))
        await store.ban(target, 0, 'manual') // permanente
        const mark = parse(await store.get())
        if (mark?.ip && ipKey(mark.ip) === target) {
          await store.clear()
          forget('audr:mark')
        }
        return json(200, await state())
      }
      case 'unban': {
        const target = String(body.ip ?? '').trim().slice(0, 64)
        if (target) await store.unban(target)
        return json(200, await state())
      }
      default:
        return json(400, { error: 'Ação desconhecida.' })
    }
  } catch (err) {
    console.error('painel:', err)
    return json(502, { error: 'Falha ao acessar o banco.' })
  }
}

const PAGE = `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow, noarchive">
<meta name="referrer" content="no-referrer">
<title>Painel</title>
<style>
  :root { --bg:#0e0f13; --card:#171920; --line:#2a2d38; --text:#e8e6e1; --muted:#9a9aa3; --gold:#e6b450; --red:#e5534b; --green:#57ab5a; }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--bg); color:var(--text); font:15px/1.45 system-ui,-apple-system,Segoe UI,Roboto,sans-serif; }
  main { max-width: 880px; margin: 0 auto; padding: 24px 16px 60px; }
  h1 { font-size: 20px; margin: 0 0 4px; }
  h2 { font-size: 15px; margin: 0 0 12px; color: var(--gold); text-transform: uppercase; letter-spacing: .06em; }
  .card { background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 16px; margin-top: 16px; }
  .muted { color: var(--muted); font-size: 13px; }
  .row { display:flex; gap:8px; flex-wrap:wrap; align-items:center; }
  input { background:#0b0c10; color:var(--text); border:1px solid var(--line); border-radius:8px; padding:10px 12px; font:inherit; min-width:0; }
  input:focus { outline: 2px solid var(--gold); outline-offset: 1px; }
  button { background:#262935; color:var(--text); border:1px solid var(--line); border-radius:8px; padding:9px 14px; font:inherit; cursor:pointer; }
  button:hover { border-color: var(--gold); }
  button.primary { background: var(--gold); color:#1a1408; border-color: var(--gold); font-weight: 600; }
  button.danger { background: transparent; color: var(--red); border-color: #5a2a28; }
  button.small { padding: 4px 10px; font-size: 13px; }
  .login { max-width: 360px; margin: 12vh auto 0; }
  .login input { width: 100%; margin-top: 8px; }
  .login button { width: 100%; margin-top: 12px; }
  .err { color: var(--red); min-height: 20px; margin-top: 8px; font-size: 14px; }
  table { width:100%; border-collapse: collapse; font-size: 13px; }
  th, td { text-align:left; padding: 7px 6px; border-bottom: 1px solid var(--line); vertical-align: top; }
  th { color: var(--muted); font-weight: 500; }
  td.ip { font-family: ui-monospace, Menlo, monospace; white-space: nowrap; }
  .tag { display:inline-block; padding:1px 8px; border-radius:99px; font-size:12px; border:1px solid var(--line); }
  .tag.ok { color: var(--green); border-color:#2b4a2c; }
  .tag.bad { color: var(--red); border-color:#5a2a28; }
  .tag.wait { color: var(--gold); border-color:#5a4a28; }
  .scroll { overflow-x: auto; }
  .mark { display:grid; grid-template-columns: auto 1fr; gap: 4px 14px; }
  .top { display:flex; justify-content:space-between; align-items:center; gap: 12px; }
  [hidden] { display: none !important; }
  .tabs { display:flex; gap:4px; margin-top:14px; padding:4px; background:var(--card); border:1px solid var(--line); border-radius:12px; }
  .tabs button { flex:1; border:0; background:transparent; color:var(--muted); font-weight:600; padding:10px; border-radius:9px; }
  .tabs button.on { background:#262935; color:var(--gold); box-shadow: inset 0 0 0 1px #5a4a28; }
  .kpis { display:grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap:8px; }
  .kpi { background:#12141a; border:1px solid var(--line); border-radius:10px; padding:10px 12px; min-width:0; }
  .kpi .l { font-size:11px; letter-spacing:.06em; text-transform:uppercase; color:var(--muted); }
  .kpi .v { font-size:20px; font-weight:700; line-height:1.25; margin-top:2px; }
  .kpi .s { font-size:12px; color:var(--muted); margin-top:2px; }
  .chip { display:inline-flex; align-items:center; gap:5px; padding:1px 8px; border-radius:99px; font-size:12px; font-weight:700; border:1px solid var(--line); background:#12141a; white-space:nowrap; }
  .chip i { width:8px; height:8px; border-radius:50%; display:inline-block; }
  .plan h3 { font-size:13px; margin:20px 0 8px; color:var(--text); display:flex; justify-content:space-between; align-items:baseline; gap:8px; flex-wrap:wrap; }
  .plan h3 small { font-weight:400; color:var(--muted); font-size:12px; }
  .leg { display:flex; flex-wrap:wrap; gap:4px 12px; font-size:12px; color:var(--muted); margin:2px 0 6px; }
  .leg span { display:inline-flex; align-items:center; gap:5px; }
  .leg i { width:10px; height:10px; border-radius:3px; display:inline-block; }
  .chart { position:relative; }
  .chart svg { display:block; overflow:visible; }
  .chart text { fill: var(--muted); font-size: 10.5px; font-family: inherit; }
  .chart text.lbl { fill: var(--text); font-weight: 600; }
  .forts { display:grid; gap:6px; }
  .fort { display:grid; grid-template-columns: 22px minmax(0,1fr) 34%; gap:8px; align-items:center; font-size:13px; }
  .fort .n { color:var(--muted); font-weight:700; text-align:center; }
  .fort .bar { height:10px; border-radius:4px; background:#262935; overflow:hidden; }
  .fort .bar span { display:block; height:100%; border-radius:4px; background:var(--gold); }
  .fort .tags { display:flex; gap:4px; flex-wrap:wrap; margin-top:3px; }
  .fort .tags .chip { font-weight:500; font-size:11px; color:var(--muted); }
  .walls { display:grid; grid-template-columns: repeat(3, minmax(0,1fr)); gap:8px; }
  .wall { background:#12141a; border:1px solid var(--line); border-radius:10px; padding:10px; text-align:center; font-size:12px; }
  .wall .pcs { display:flex; justify-content:center; align-items:center; gap:6px; margin:8px 0 6px; }
  .wall .pc { width:22px; height:22px; border-radius:50%; border:2px solid #0e0f13; box-shadow:0 0 0 1px var(--line); }
  .wall .pc.c { width:30px; height:30px; border-radius:7px; }
  .wm-marks { display:flex; flex-wrap:wrap; gap:6px; margin-top:8px; }
  @media (max-width: 560px) { .walls { grid-template-columns: 1fr; } .kpi .v { font-size:17px; } }
</style>
</head>
<body>
<main>
  <section id="login" class="card login" hidden>
    <h1>Entrar</h1>
    <form id="lf" autocomplete="on">
      <input id="u" name="username" autocomplete="username" placeholder="Usuário" required>
      <input id="p" name="password" type="password" autocomplete="current-password" placeholder="Senha" required>
      <button class="primary" type="submit">Entrar</button>
      <div class="err" id="lerr"></div>
    </form>
  </section>

  <section id="app" hidden>
    <div class="top">
      <div><h1>Painel</h1><div class="muted" id="db"></div></div>
      <div class="row"><button id="refresh">Atualizar</button><button id="logout">Sair</button></div>
    </div>
    <div class="err" id="aerr"></div>
    <div class="tabs" role="tablist">
      <button role="tab" data-tab="plan">Estratégia</button>
      <button role="tab" data-tab="ips">IPs</button>
    </div>

    <div data-pane="plan">
      <div class="card plan"><div id="plan"><span class="muted">Carregando…</span></div></div>
    </div>

    <div data-pane="ips">
      <div class="card">
        <h2>Marcação atual do Audr</h2>
        <div id="mark"></div>
      </div>
      <div class="card">
        <h2>Bloquear IP</h2>
        <div class="row">
          <input id="bip" placeholder="IP" style="flex:1 1 200px">
          <button class="danger" id="bbtn">Bloquear</button>
        </div>
      </div>
      <div class="card">
        <h2>IPs bloqueados (sem acesso ao site)</h2>
        <div class="scroll" id="bans"></div>
      </div>
      <div class="card">
        <h2>Tentativas por IP (registro)</h2>
        <div class="scroll" id="ips"></div>
      </div>
      <div class="card">
        <h2>Registro (últimas 200)</h2>
        <div class="scroll" id="log"></div>
      </div>
    </div>
  </section>
</main>
<script>
(() => {
  const $ = (id) => document.getElementById(id)
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]))
  const fmt = (t) => t ? new Date(t).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit', second:'2-digit' }) : '—'
  const dur = (s) => !(s > 0) ? 'nunca' : ( (s >= 86400 ? Math.round(s/86400) + ' d' : s >= 3600 ? Math.round(s/3600) + ' h' : Math.ceil(s/60) + ' min'))
  const tag = (r) => '<span class="tag ' + (r === 'ok' ? 'ok' : r === 'espera' || r === 'limite geral' ? 'wait' : 'bad') + '">' + esc(r) + '</span>'
  const ENDPOINT = '/api/painel'

  async function call(action, extra) {
    const res = await fetch(ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify({ action, ...extra }) })
    const data = await res.json().catch(() => ({}))
    if (res.status === 401 && action !== 'login') { show(false); throw new Error('') }
    if (!res.ok) throw new Error(data.error || 'Erro ' + res.status)
    return data
  }

  const fmtD = (t) => {
    if (!t) return '—'
    const s = new Date(t).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(/[.,]/g, '')
    return s.charAt(0).toUpperCase() + s.slice(1)
  }
  const hh = (h) => String(h).padStart(2, '0') + 'h'
  const RN = { alsius: 'Alsius', ignis: 'Ignis', syrtis: 'Syrtis' }
  const rn = (r) => '<b class="r-' + esc(r) + '">' + esc(RN[r] || r) + '</b>'
  const tier = (t) => '<span class="t' + t + '">' + t + '</span>'
  const winTxt = (w) => fmtD(w.start) + ' até ' + new Date(w.end).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' })

  const COL = { alsius: '#7cb8f0', ignis: '#ff8a50', syrtis: '#6fd67f' }
  const TIER = { 4: '#57ab5a', 3: '#a6d36b', 2: '#e6b450', 0: '#e5534b' }
  const chip = (r) => '<span class="chip"><i style="background:' + COL[r] + '"></i>' + RN[r] + '</span>'
  const tchip = (r, t) => '<span class="chip" title="Balanço ' + t + '"><i style="background:' + COL[r] + '"></i>' + RN[r].slice(0, 1) + ' <span style="color:' + goodOf(r === 'syrtis' ? mineLevel(t) : enemyLevel(t)) + '">' + t + '</span></span>'
  const left = (ms) => { if (ms <= 0) return 'agora'; const d = Math.floor(ms / 864e5), h = Math.floor(ms % 864e5 / 36e5), m = Math.floor(ms % 36e5 / 6e4); return d ? d + 'd ' + h + 'h' : h ? h + 'h ' + m + 'min' : m + ' min' }
  const brtDay = (t) => new Date(t).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit' })
  const brtH = (t) => Number(new Date(t).toLocaleString('en-GB', { timeZone: 'America/Sao_Paulo', hour: '2-digit', hourCycle: 'h23' }))
  let lastPlan = null

  // verde = bom para Syrtis, vermelho = ruim para Syrtis
  const GOOD = { 2: '#3fa45a', 1: '#9ccc65', 0: '#5d6270', '-1': '#e0913a', '-2': '#e5534b' }
  const goodOf = (v) => GOOD[Math.max(-2, Math.min(2, v))]
  const mineLevel = (t) => (t >= 4 ? 2 : t === 3 ? 1 : t === 2 ? 0 : -2) // balanço de Syrtis: alto = bom
  const enemyLevel = (t) => (t >= 4 ? -2 : t === 3 ? -1 : t === 2 ? 0 : 2) // balanço do inimigo: alto = ruim
  const advText = (d) => (d > 0 ? '+' + d : String(d))

  /** linha do tempo: vantagem de Syrtis + balanço de cada reino, com as invasões planejadas */
  function timeline(s, W) {
    const st = s.plan.strip, b = s.plan.best, wm = s.wm
    const narrow = W < 520
    const padL = narrow ? 82 : 128, top = 58
    const adv = (src, i) => src.syrtis[i] - Math.max(src.alsius[i], src.ignis[i])
    const n = st.n
    const rows = [
      { label: narrow ? 'Vantagem' : 'Vantagem de Syrtis', sub: 'com o plano', h: 26, vals: Array.from({ length: n }, (_, i) => adv(st.plan, i)), level: (v) => v, text: advText, tip: (v) => 'Syrtis ' + advText(v) + ' contra o inimigo mais forte' },
      { label: narrow ? 'sem plano' : 'Vantagem sem plano', h: 14, vals: Array.from({ length: n }, (_, i) => adv(st.base, i)), level: (v) => v, text: advText, tip: (v) => 'sem desejos novos: ' + advText(v), faint: true },
      { label: 'Syrtis', realm: 'syrtis', h: 18, vals: st.plan.syrtis, level: mineLevel, text: String, tip: (v) => 'Syrtis balanço ' + v },
      { label: 'Alsius', realm: 'alsius', h: 18, vals: st.plan.alsius, level: enemyLevel, text: String, tip: (v) => 'Alsius balanço ' + v + (v >= 3 ? ' (forte: ruim para Syrtis)' : '') },
      { label: 'Ignis', realm: 'ignis', h: 18, vals: st.plan.ignis, level: enemyLevel, text: String, tip: (v) => 'Ignis balanço ' + v + (v >= 3 ? ' (forte: ruim para Syrtis)' : '') },
    ]
    const gap = 5
    let y = top
    rows.forEach((r, k) => { r.y = y; y += r.h + gap + (k === 1 ? 10 : 0) })
    const H = y + 16
    const t0 = st.from, t1 = st.from + n * st.step
    const x = (t) => padL + (t - t0) / (t1 - t0) * (W - padL)
    const cw = (W - padL) / n
    let g = ''
    // dias
    let lastX = -1e9
    for (let d = t0; d < t1; d += 36e5) {
      if (brtH(d) !== 0) continue
      const xx = x(d)
      g += '<line x1="' + xx + '" x2="' + xx + '" y1="' + (top - 4) + '" y2="' + (H - 16) + '" stroke="#2a2d38"/>'
      if (xx < W - 30 && xx - lastX >= 40) { g += '<text x="' + (xx + 3) + '" y="' + (H - 2) + '">' + brtDay(d + 36e5) + '</text>'; lastX = xx }
    }
    for (const r of rows) {
      const ty = r.y + r.h / 2 + 4
      g += '<text class="lbl" x="0" y="' + ty + '"' + (r.faint ? ' style="fill:#9a9aa3;font-weight:400"' : '') + '>' + (r.realm ? '<tspan fill="' + COL[r.realm] + '">● </tspan>' : '') + r.label + '</text>'
      // trechos com o mesmo valor viram uma barra só, com o número dentro
      let i = 0
      while (i < n) {
        let j = i
        while (j + 1 < n && r.vals[j + 1] === r.vals[i]) j++
        const xa = padL + i * cw, wd = (j - i + 1) * cw
        const v = r.vals[i]
        g += '<rect x="' + (xa + 1).toFixed(1) + '" y="' + r.y + '" width="' + Math.max(1, wd - 2).toFixed(1) + '" height="' + r.h + '" rx="4" fill="' + goodOf(r.level(v)) + '" fill-opacity="' + (r.faint ? 0.55 : 0.92) + '"><title>' + r.tip(v) + ' · ' + fmtD(t0 + i * st.step) + ' → ' + fmtD(t0 + (j + 1) * st.step) + '</title></rect>'
        if (!r.faint && wd >= 18) g += '<text x="' + (xa + wd / 2).toFixed(1) + '" y="' + (r.y + r.h / 2 + 4) + '" text-anchor="middle" style="fill:#0e0f13;font-weight:800;font-size:' + (r.h > 20 ? 12 : 10.5) + 'px">' + r.text(v) + '</text>'
        i = j + 1
      }
    }
    const flag = (t, label, color, row) => {
      const xx = x(t)
      return '<line x1="' + xx + '" x2="' + xx + '" y1="' + (row * 12 + 8) + '" y2="' + (H - 16) + '" stroke="' + color + '" stroke-width="2"' + (label === 'agora' ? '' : ' stroke-dasharray="4 3"') + '/>'
        + '<text class="lbl" x="' + Math.min(xx + 4, W - 64) + '" y="' + (row * 12 + 12) + '" style="fill:' + color + '">' + label + '</text>'
    }
    g += flag(s.now, 'agora', '#e8e6e1', 0)
    const shade = (st0, color) => st0.invasions.map((iv) => '<rect x="' + x(iv.start) + '" y="' + (top - 6) + '" width="' + Math.max(3, x(iv.end) - x(iv.start)) + '" height="' + (H - top - 10) + '" fill="' + color + '" fill-opacity=".2" rx="2"><title>' + RN[iv.target] + ' · ' + fmtD(iv.start) + '</title></rect>').join('')
    if (b && b.filler) g += shade(b.filler, '#e8e6e1') + flag(b.filler.start, '① normal', '#e8e6e1', 1)
    if (b && b.wm) g += shade(b.wm, '#e6b450')
    g += flag(wm.release, 'WM libera', '#e6b450', 2)
    if (b && b.wm) g += flag(b.wm.start, '② WM', '#e6b450', 3)
    return '<div class="chart"><svg width="' + W + '" height="' + H + '">' + g + '</svg></div>'
  }

  /** 24 h: atividade de cada reino + janelas recomendadas */
  function dayChart(s, W) {
    const H = 170, padL = 4, padB = 20, top = 8
    const ih = H - padB - top
    const x = (h) => padL + h / 24 * (W - padL)
    const y = (v) => top + ih - v * ih
    let g = ''
    const band = (h, len, color, op) => '<rect x="' + x(h) + '" y="' + top + '" width="' + (x(len) - x(0)) + '" height="' + ih + '" fill="' + color + '" fill-opacity="' + op + '"/>'
    for (const w of s.fortWar.hours) {
      const a = w.h, e = a + 3
      g += band(a, Math.min(3, 24 - a), '#57ab5a', .14)
      if (e > 24) g += band(0, e - 24, '#57ab5a', .14)
    }
    const b = s.plan.best
    if (b) for (const iv of (b.filler || b.wm).invasions) { const hh0 = iv.h; g += band(hh0, Math.min(3, 24 - hh0), '#e6b450', .22); if (hh0 + 3 > 24) g += band(0, hh0 + 3 - 24, '#e6b450', .22) }
    for (const v of [0.5, 1]) g += '<line x1="' + padL + '" x2="' + W + '" y1="' + y(v) + '" y2="' + y(v) + '" stroke="#2a2d38"/>'
    for (const r of ['alsius', 'ignis', 'syrtis']) {
      const a = s.hours.act[r]
      const pts = a.concat([a[0]]).map((v, h) => x(h).toFixed(1) + ',' + y(v).toFixed(1)).join(' ')
      g += '<polyline points="' + pts + '" fill="none" stroke="' + COL[r] + '" stroke-width="' + (r === 'syrtis' ? 3 : 2) + '" stroke-linejoin="round"/>'
    }
    for (let h = 0; h < 24; h += 3) g += '<text x="' + Math.min(x(h), W - 18) + '" y="' + (H - 4) + '" text-anchor="' + (h === 0 ? 'start' : 'middle') + '">' + hh(h % 24) + '</text>'
    // pontos para dica
    for (let h = 0; h < 24; h++) g += '<rect x="' + x(h) + '" y="' + top + '" width="' + (x(1) - x(0)) + '" height="' + ih + '" fill="transparent"><title>' + hh(h) + ' — ' + ['syrtis', 'alsius', 'ignis'].map((r) => RN[r] + ' ' + Math.round(s.hours.act[r][h] * 100) + '%').join(' · ') + '</title></rect>'
    return '<div class="leg"><span><i style="background:' + COL.syrtis + '"></i>Syrtis</span><span><i style="background:' + COL.alsius + '"></i>Alsius</span><span><i style="background:' + COL.ignis + '"></i>Ignis</span><span><i style="background:#57ab5a;opacity:.5"></i>guerra de fortes</span><span><i style="background:#e6b450;opacity:.6"></i>invasão</span></div>'
      + '<div class="chart"><svg width="' + W + '" height="' + H + '">' + g + '</svg></div>'
  }

  /** mapa de calor 24 h (linhas = reinos) */
  function heat(rowsData, W, color, fmtTip, mark) {
    const padL = 56, cell = (W - padL) / 24, rowH = 22
    const H = rowsData.length * (rowH + 3) + 16
    const max = Math.max(0.01, ...rowsData.flatMap((r) => r.vals.map((v) => Math.max(0, v))))
    let g = ''
    rowsData.forEach((r, k) => {
      const y = k * (rowH + 3)
      g += '<text class="lbl" x="0" y="' + (y + 15) + '"><tspan fill="' + COL[r.realm] + '">●</tspan> ' + RN[r.realm] + '</text>'
      r.vals.forEach((v, h) => {
        const a = Math.max(0, v) / max
        const best = mark && mark(r, h)
        g += '<rect x="' + (padL + h * cell + 1).toFixed(1) + '" y="' + y + '" width="' + (cell - 2).toFixed(1) + '" height="' + rowH + '" rx="3" fill="' + (a > 0 ? color : '#1d2029') + '" fill-opacity="' + (a > 0 ? (0.15 + a * 0.85).toFixed(2) : 1) + '"' + (best ? ' stroke="#e8e6e1" stroke-width="2"' : '') + '><title>' + RN[r.realm] + ' · ' + hh(h) + ': ' + fmtTip(v) + '</title></rect>'
      })
    })
    for (let h = 0; h < 24; h += 3) g += '<text x="' + (padL + h * cell) + '" y="' + (H - 2) + '">' + hh(h) + '</text>'
    return '<div class="chart"><svg width="' + W + '" height="' + H + '">' + g + '</svg></div>'
  }

  /** barras por noite para cada reino que falta: verde acima de 0 = boa, vermelho abaixo = ruim */
  function nightChart(s, W) {
    const dr = s.plan.dayRank, b = s.plan.best
    const targets = (s.plan.missingNow.length ? s.plan.missingNow : ['alsius', 'ignis'])
    const padL = 64, rowH = 70, gap = 14
    const H = targets.length * (rowH + gap) + 16
    const nights = []
    for (let d = dr.from; d < dr.to; d += 864e5) nights.push(d)
    const cw = (W - padL) / nights.length
    const all = targets.flatMap((t) => dr.targets[t].map((x) => x.score))
    const maxPos = Math.max(0.05, ...all.filter((v) => v > 0))
    const maxNeg = Math.max(0.05, ...all.filter((v) => v < 0).map(Math.abs))
    const inNight = (iv, t, day) => iv.target === t && iv.start >= day && iv.start < day + 864e5
    const picked = (t, day) => [b && b.filler, b && b.wm].filter(Boolean).find((st0) => st0.invasions.some((iv) => inNight(iv, t, day)))
    const pickedHour = (t, day) => { for (const st0 of [b && b.filler, b && b.wm].filter(Boolean)) for (const iv of st0.invasions) if (inNight(iv, t, day)) return iv.h; return null }
    let g = ''
    targets.forEach((t, k) => {
      const y0 = k * (rowH + gap), mid = y0 + rowH / 2
      g += '<text class="lbl" x="0" y="' + (mid + 4) + '"><tspan fill="' + COL[t] + '">● </tspan>' + RN[t] + '</text>'
      g += '<line x1="' + padL + '" x2="' + W + '" y1="' + mid + '" y2="' + mid + '" stroke="#2a2d38"/>'
      for (const x0 of dr.targets[t]) {
        const i = Math.round((x0.day - dr.from) / 864e5)
        if (i < 0 || i >= nights.length) continue
        const bh = Math.max(3, Math.abs(x0.score) / (x0.score > 0 ? maxPos : maxNeg) * (rowH / 2 - 12))
        const xx = padL + i * cw + 3, ww = Math.max(4, cw - 6)
        const good = x0.score > 0
        const pk = picked(t, x0.day)
        const ph = pk ? pickedHour(t, x0.day) : null
        g += '<rect x="' + xx + '" y="' + (good ? mid - bh : mid) + '" width="' + ww + '" height="' + bh + '" rx="3" fill="' + (good ? '#3fa45a' : '#e5534b') + '" fill-opacity="' + (pk ? 1 : 0.6) + '"' + (pk ? ' stroke="#e6b450" stroke-width="2"' : '') + '><title>' + RN[t] + ' · ' + fmtD(x0.start) + ' · Syrtis ' + x0.myTier + ' x ' + RN[t] + ' ' + x0.targetTier + '</title></rect>'
        if (cw >= 26 || pk) g += '<text x="' + (xx + ww / 2) + '" y="' + (good ? mid - bh - 3 : mid + bh + 11) + '" text-anchor="middle"' + (pk ? ' class="lbl" style="fill:#e6b450"' : '') + '>' + (pk ? (pk === (b && b.filler) ? '① ' : '② ') : '') + hh(ph ?? x0.h) + '</text>'
      }
    })
    let lastX = -1e9
    nights.forEach((d, i) => { const xx = padL + i * cw + cw / 2; if (xx - lastX >= 40) { g += '<text x="' + xx + '" y="' + (H - 2) + '" text-anchor="middle">' + brtDay(d + 864e5 / 2) + '</text>'; lastX = xx } })
    return '<div class="chart"><svg width="' + W + '" height="' + H + '">' + g + '</svg></div>'
  }

  /** mapa 7 x 24: verde = Syrtis conquista mais que os inimigos, vermelho = menos */
  function weekChart(s, W) {
    const wk = s.hours.week
    if (!wk.ready) {
      const pct = Math.min(100, Math.round(wk.days / 7 * 100))
      return '<div class="muted" style="font-size:13px">Precisa de 7 dias de histórico de fortes (tem ' + Math.max(0, wk.days).toFixed(1) + '). Depois disso o plano passa a usar o dia da semana, com peso crescendo até 30 dias.</div>'
        + '<div class="fort" style="grid-template-columns:1fr"><div class="bar"><span style="width:' + pct + '%"></span></div></div>'
    }
    const names = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']
    const padL = 36, cell = (W - padL) / 24, rowH = 18
    const H = 7 * (rowH + 2) + 14
    const max = Math.max(0.01, ...wk.adv.flat().map(Math.abs))
    let g = ''
    wk.adv.forEach((row, d) => {
      const y = d * (rowH + 2)
      g += '<text class="lbl" x="0" y="' + (y + 13) + '">' + names[d] + '</text>'
      row.forEach((v, h) => {
        const a = Math.abs(v) / max
        g += '<rect x="' + (padL + h * cell + 1).toFixed(1) + '" y="' + y + '" width="' + (cell - 2).toFixed(1) + '" height="' + rowH + '" rx="2" fill="' + (v > 0 ? '#3fa45a' : v < 0 ? '#e5534b' : '#1d2029') + '" fill-opacity="' + (v ? (0.15 + a * 0.85).toFixed(2) : 1) + '"><title>' + names[d] + ' ' + hh(h) + ': ' + (v > 0 ? 'Syrtis na frente' : v < 0 ? 'inimigos na frente' : 'empate') + '</title></rect>'
      })
    })
    for (let h = 0; h < 24; h += 3) g += '<text x="' + (padL + h * cell) + '" y="' + (H - 1) + '">' + hh(h) + '</text>'
    return '<div class="chart"><svg width="' + W + '" height="' + H + '">' + g + '</svg></div>'
  }

  function renderPlan(s) {
    lastPlan = s
    const box = $('plan')
    const W = Math.max(280, box.clientWidth)
    const wm = s.wm, b = s.plan.best, fw = s.fortWar
    const bal = Object.fromEntries(s.balanceNow.map((x) => [x.realm, x.tier]))
    const stLabel = { 'need-filler': 'falta 1 desejo normal', 'need-filler-late': 'próximo desejo: normal', 'waiting': 'intermediário feito ✔', 'ready': 'liberado ✔' }[wm.state]
    const stepCard = (st0, title) => '<div class="kpi"><div class="l">' + title + '</div>'
      + (st0.invasions.length
        ? st0.invasions.map((iv) => '<div style="display:flex;align-items:center;gap:6px;margin-top:4px">' + chip(iv.target) + '<b style="font-size:15px">' + fmtD(iv.start) + '</b></div>').join('')
        : '<div class="v" style="font-size:15px">sem invasão: gemas já no altar</div>')
      + '<div class="s">desejo por volta de ' + fmtD(st0.wishAt) + '</div></div>'
    const gh = s.plan.gemsHave || {}
    const gemDots = (r) => { const n = gh[r] || 0; return '<span class="chip"><i style="background:' + COL[r] + '"></i>' + RN[r] + ' ' + '◆'.repeat(n) + '<span style="opacity:.3">' + '◆'.repeat(2 - n) + '</span></span>' }
    const lvlColor = { nenhuma: '#57ab5a', baixa: '#a6d36b', 'média': '#e6b450', alta: '#e5534b' }[fw.threat.level]
    let h = '<div class="kpis">'
      + '<div class="kpi"><div class="l">WM libera em</div><div class="v">' + left(wm.release - s.now) + '</div><div class="s">' + fmtD(wm.release) + ' · ' + stLabel + '</div></div>'
      + '<div class="kpi"><div class="l">Gemas no altar de Syrtis</div><div class="v" style="display:flex;gap:4px;flex-wrap:wrap;font-size:15px">' + gemDots('alsius') + gemDots('ignis') + '</div><div class="s">' + (s.plan.missingNow.length ? 'falta invadir: ' + s.plan.missingNow.map((r) => RN[r]).join(' e ') : 'todas as gemas: pode desejar') + '</div></div>'
      + (b && b.filler ? stepCard(b.filler, '① Desejo normal') : '')
      + (b ? stepCard(b.wm, '② Desejo WM') : '')
      + '<div class="kpi"><div class="l">Balanço agora</div><div class="v" style="display:flex;gap:4px;flex-wrap:wrap;font-size:15px">' + ['syrtis', 'alsius', 'ignis'].map((r) => tchip(r, bal[r])).join('') + '</div><div class="s">Syrtis igual ou acima do inimigo mais forte por ' + (b ? b.balance.advHours : s.plan.baseline.advHours) + ' h nos próx. 10 dias</div></div>'
      + '<div class="kpi"><div class="l">Ameaça à muralha</div><div class="v" style="color:' + lvlColor + '">' + esc(fw.threat.level) + '</div><div class="s">' + (fw.threat.lost.length ? fw.threat.lost.map((f) => esc(f.name.replace('Fort ', '')) + ' com ' + RN[f.owner]).join(', ') : 'fortes em casa') + '</div></div>'
      + '</div>'
    if (s.myWishes.length) {
      h += '<div class="wm-marks"><span class="muted" style="font-size:12px;align-self:center">Desejos de Syrtis — marque o WM:</span>'
        + s.myWishes.map((t) => { const on = Math.abs(t - wm.lastWm) < 60000; return '<button class="small"' + (on ? ' disabled style="border-color:#e6b450;color:#e6b450"' : '') + ' data-wm="' + t + '">' + fmtD(t) + (on ? ' · WM' : '') + '</button>' }).join('') + '</div>'
    }
    h += '<h3>Linha do tempo <small>① desejo normal · ② desejo WM · números = balanço</small></h3>'
      + '<div class="leg"><span><i style="background:' + GOOD[2] + '"></i>bom para Syrtis</span><span><i style="background:' + GOOD[1] + '"></i>um pouco bom</span><span><i style="background:' + GOOD[0] + '"></i>neutro</span><span><i style="background:' + GOOD[-1] + '"></i>um pouco ruim</span><span><i style="background:' + GOOD[-2] + '"></i>ruim para Syrtis</span></div>'
      + '<p class="muted" style="font-size:12px;margin:0 0 6px">Vantagem = balanço de Syrtis menos o do inimigo mais forte. Inimigo com balanço alto aparece em vermelho.</p>'
      + timeline(s, W)
    if (s.plan.fillerOptions && s.plan.fillerOptions.length) h += '<div class="leg" style="margin-top:6px">Outras opções para ①: ' + s.plan.fillerOptions.map((o) => '<span class="chip">' + fmtD(o.filler.start) + ' · ' + o.filler.invasions.map((iv) => RN[iv.target]).join(' + ') + '</span>').join('') + '</div>'
    h += '<h3>Relógio do servidor <small>atividade de cada reino por hora (7 dias, Brasília)</small></h3>' + dayChart(s, W)
    const chosen = b ? (b.filler || b.wm).invasions : []
    const oppBest = (r, hh0) => chosen.some((iv) => iv.target === r.realm && iv.h === hh0)
    h += '<h3>Melhor noite para invadir cada reino <small>noite = 12h às 12h · altura = qualidade · hora no topo</small></h3>' + nightChart(s, W)
    h += '<h3>Dia da semana × horário <small>conquistas de Syrtis − inimigos, últimos ' + Math.round(s.hours.week.days) + ' de 30 dias</small></h3>' + weekChart(s, W)
    h += '<h3>Onde invadir <small>oportunidade por hora: Syrtis ativo, alvo fraco, sem contra-ataque do 3º reino</small></h3>'
      + heat(['alsius', 'ignis'].map((r) => ({ realm: r, vals: s.hours.opp[r] })), W, '#57ab5a', (v) => v > 0 ? 'boa (' + v.toFixed(2) + ')' : 'ruim', oppBest)
    h += '<h3>Quando atacam Syrtis <small>invasões, gemas e fortes de casa tomados por hora</small></h3>'
      + heat(['alsius', 'ignis'].map((r) => ({ realm: r, vals: s.hours.threat[r] })), W, '#e5534b', (v) => Math.round(v * 100) + '% do pico')
    const maxScore = Math.max(1, ...fw.targets.map((t) => t.score))
    h += '<h3>Fortes prioritários <small>' + (fw.byHistory ? Math.round(fw.histDays) + ' dias de histórico' : 'histórico curto: estimativa') + '</small></h3><div class="forts">'
      + fw.targets.map((t, i) => {
        const hold = (t.why.find((w) => w.includes('segura')) || '').match(/~([0-9]+) min/)
        const tags = [t.home === 'syrtis' ? 'nosso' : null, t.type === 'castle' ? 'castelo' : null, hold ? 'segura ~' + hold[1] + ' min' : null, t.why.some((w) => w.includes('pouco ativo')) ? 'dono pouco ativo' : null].filter(Boolean)
        return '<div class="fort"><span class="n">' + (i + 1) + '</span><div><b>' + esc(t.name) + '</b> <span class="chip"><i style="background:' + COL[t.owner] + '"></i>' + RN[t.owner] + '</span><div class="tags">' + tags.map((x) => '<span class="chip">' + esc(x) + '</span>').join('') + '</div></div><div class="bar" title="' + esc(t.why.join(' · ')) + '"><span style="width:' + Math.round(t.score / maxScore * 100) + '%"></span></div></div>'
      }).join('') + '</div>'
    // muralhas (mini mapa)
    const wallBox = (realm, castle, forts, foot) => '<div class="wall"><b style="color:' + COL[realm] + '">' + RN[realm] + '</b><div class="pcs">'
      + forts.slice(0, 1).map((f) => '<span class="pc" style="background:' + COL[f.owner] + '" title="' + esc(f.name) + ': ' + RN[f.owner] + '"></span>').join('')
      + '<span class="pc c" style="background:' + COL[castle.owner] + '" title="' + esc(castle.name) + ': ' + RN[castle.owner] + '"></span>'
      + forts.slice(1).map((f) => '<span class="pc" style="background:' + COL[f.owner] + '" title="' + esc(f.name) + ': ' + RN[f.owner] + '"></span>').join('')
      + '</div><div class="muted">' + foot + '</div></div>'
    h += '<h3>Muralhas <small>■ castelo · ● fortes, na cor de quem está com eles</small></h3><div class="walls">'
      + fw.walls.map((w) => wallBox(w.realm, w.castle, w.forts, w.haveCastle ? '<b style="color:#e6b450">vulnerando: castelo nosso</b>' : 'falta o castelo · ' + w.fortsOut + '/2 fortes fora')).join('')
    const myWall = s.myWall
    if (myWall) h += wallBox('syrtis', myWall.castle, myWall.forts, 'ameaça ' + esc(fw.threat.level))
    h += '</div>'
    h += '<div class="leg" style="margin-top:14px"><span class="chip">perfil por hora: ' + s.hours.profileDays + '/30 dias</span><span class="chip">histórico de fortes: ' + Math.max(0, Math.floor(s.hours.week.days)) + '/30 dias</span><span class="chip">balanço: últimos 10 dias de desejos</span></div>'
    h += '<p class="muted" style="margin-top:8px">Monitor: ' + fmtD(s.generatedAt ? Date.parse(s.generatedAt) : 0) + ' · horários em Brasília · passe o mouse/toque nos gráficos para ver os detalhes.</p>'
    box.innerHTML = h
  }
  async function loadPlan() { try { renderPlan(await call('strategy')) } catch (e) { if (e.message) $('plan').innerHTML = '<span class="err">' + esc(e.message) + '</span>' } }

  function show(app) { $('login').hidden = app; $('app').hidden = !app }

  function render(s) {
    show(true)
    $('aerr').textContent = ''
    $('db').textContent = s.persistent ? 'Banco conectado' : 'Sem banco (modo local)'
    const m = s.mark
    $('mark').innerHTML = m
      ? '<div class="mark"><span class="muted">Nome</span><b>' + esc(m.name) + '</b>'
        + '<span class="muted">Hora</span><span>' + fmt(m.at) + '</span>'
        + '<span class="muted">Posição</span><span>' + esc(m.x) + ', ' + esc(m.y) + '</span>'
        + '<span class="muted">IP</span><span class="ip">' + esc(m.ip || '—') + '</span>'
        + '<span class="muted">Local</span><span>' + esc(m.geo || '—') + '</span></div>'
        + '<div class="row" style="margin-top:12px"><button class="danger" data-act="clear">Limpar marcação</button>'
        + (m.ip ? '<button class="danger" data-act="ban" data-ip="' + esc(m.ip) + '">Bloquear este IP e limpar</button>' : '') + '</div>'
      : '<span class="muted">Nenhuma marcação.</span>'

    $('bans').innerHTML = s.bans.length
      ? '<table><tr><th>IP</th><th>Motivo</th><th>Desde</th><th>Expira</th><th></th></tr>'
        + s.bans.map((b) => '<tr><td class="ip">' + esc(b.ip) + '</td><td>' + esc(b.reason) + '</td><td>' + fmt(b.at) + '</td><td>' + dur(b.expiresIn) + '</td><td><button class="small" data-act="unban" data-ip="' + esc(b.ip) + '">Desbloquear</button></td></tr>').join('')
        + '</table>'
      : '<span class="muted">Nenhum IP bloqueado.</span>'

    const banned = new Set(s.bans.map((b) => b.ip))
    const by = new Map()
    for (const e of s.log) {
      const g = by.get(e.ip) || { ip: e.ip, geo: e.geo, n: 0, names: new Set(), last: 0 }
      g.n++; g.names.add(e.name); g.last = Math.max(g.last, e.at)
      by.set(e.ip, g)
    }
    const groups = [...by.values()].sort((a, b) => b.n - a.n)
    $('ips').innerHTML = groups.length
      ? '<table><tr><th>IP</th><th>Local</th><th>Tentativas</th><th>Nomes</th><th>Última</th><th></th></tr>'
        + groups.map((g) => '<tr><td class="ip">' + esc(g.ip) + '</td><td>' + esc(g.geo || '—') + '</td><td>' + g.n + '</td><td>' + esc([...g.names].join(', ')) + '</td><td>' + fmt(g.last) + '</td><td>'
          + (banned.has(g.ip) ? '<span class="tag bad">bloqueado</span>' : '<button class="small danger" data-act="ban" data-ip="' + esc(g.ip) + '">Bloquear</button>') + '</td></tr>').join('')
        + '</table>'
      : '<span class="muted">Sem registros.</span>'

    $('log').innerHTML = s.log.length
      ? '<table><tr><th>Hora</th><th>Nome</th><th>IP</th><th>Local</th><th>Resultado</th><th>Navegador</th></tr>'
        + s.log.map((e) => '<tr><td>' + fmt(e.at) + '</td><td>' + esc(e.name) + '</td><td class="ip">' + esc(e.ip) + '</td><td>' + esc(e.geo || '—') + '</td><td>' + tag(e.result) + '</td><td class="muted">' + esc(e.ua) + '</td></tr>').join('')
        + '</table>'
      : '<span class="muted">Sem registros.</span>'
  }

  async function run(action, extra) {
    try { render(await call(action, extra)) } catch (e) { if (e.message) $('aerr').textContent = e.message }
  }

  $('lf').addEventListener('submit', async (ev) => {
    ev.preventDefault()
    $('lerr').textContent = ''
    try {
      const s = await call('login', { user: $('u').value, pass: $('p').value })
      $('p').value = ''
      render(s)
      loadPlan()
    } catch (e) { $('lerr').textContent = e.message }
  })
  $('refresh').onclick = () => { run('state'); loadPlan() }
  const setTab = (id) => {
    document.querySelectorAll('[data-tab]').forEach((b) => { b.classList.toggle('on', b.dataset.tab === id); b.setAttribute('aria-selected', b.dataset.tab === id) })
    document.querySelectorAll('[data-pane]').forEach((p) => { p.hidden = p.dataset.pane !== id })
    try { localStorage.setItem('pnl-tab', id) } catch {}
    if (id === 'plan' && lastPlan) renderPlan(lastPlan)
  }
  document.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => setTab(b.dataset.tab)))
  let tabStart = 'plan'
  try { tabStart = localStorage.getItem('pnl-tab') || 'plan' } catch {}
  setTab(tabStart)
  let rz = null
  addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => lastPlan && renderPlan(lastPlan), 150) })
  $('logout').onclick = async () => { try { await call('logout') } catch {} ; show(false) }
  $('bbtn').onclick = () => { const ip = $('bip').value.trim(); if (ip && confirm('Bloquear ' + ip + ' para sempre?')) { run('ban', { ip }); $('bip').value = '' } }
  document.addEventListener('click', async (ev) => {
    const w = ev.target.closest('button[data-wm]')
    if (w) {
      if (!confirm('Marcar o desejo de ' + fmtD(Number(w.dataset.wm)) + ' como o último WM?')) return
      try { renderPlan(await call('wm', { at: Number(w.dataset.wm) })) } catch (e) { if (e.message) $('aerr').textContent = e.message }
      return
    }
    const b = ev.target.closest('button[data-act]')
    if (!b) return
    const act = b.dataset.act, ip = b.dataset.ip
    const msg = act === 'clear' ? 'Limpar a marcação atual?' : act === 'ban' ? 'Bloquear ' + ip + ' para sempre?' : 'Desbloquear ' + ip + '?'
    if (confirm(msg)) run(act, ip ? { ip } : undefined)
  })

  call('state').then((s) => { render(s); loadPlan() }).catch(() => show(false))
  setInterval(() => { if (!$('app').hidden) loadPlan() }, 60000)
  setInterval(() => { if (!$('app').hidden) call('state').then(render).catch(() => {}) }, 15000)
})()
</script>
</body>
</html>`
