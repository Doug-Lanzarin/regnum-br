// Painel de administração do Audr (página + ações). Não é linkado em lugar nenhum do site.
// GET  → página HTML (login ou painel)
// POST → { action: login | logout | state | clear | ban | unban }
// Senha guardada só como hash scrypt; sessão em cookie HttpOnly, válida por 8 h.
// Bloqueios de IP são permanentes: só saem quando o admin clica em Desbloquear.
// Login: 5 erros por IP em 1 h bloqueiam novas tentativas desse IP por 1 h.

import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto'
import { kv, store } from './audr.js'
import { clientIp, ipKey, foreignOrigin, notBrowser, readJson, burst, forget } from './_guard.js'
import { readWarlog, readHistory } from './warlog.js'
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
  const [warlog, hist, wmRaw] = await Promise.all([readWarlog(), readHistory(), kv.get(WM_KEY)])
  const lastWm = Number(wmRaw) || undefined
  const plan = buildStrategy({ warlog, hist, realm: MY_REALM, lastWm })
  const cut = Date.now() - 14 * 24 * 3600 * 1000
  plan.myWishes = mergeWishes(warlog?.wishes ?? [], SEED_WISHES)
    .filter((w) => w.realm === MY_REALM && w.at >= cut)
    .map((w) => w.at)
  plan.wmManual = Boolean(lastWm)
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
  .plan h3 { font-size: 14px; margin: 18px 0 8px; color: var(--text); }
  .plan h3:first-child { margin-top: 0; }
  .plan p { margin: 6px 0; }
  .steps { display: grid; gap: 8px; }
  .step { padding: 10px 12px; border: 1px solid var(--line); border-radius: 10px; background: #12141a; }
  .step b.k { color: var(--gold); }
  .big { font-size: 17px; font-weight: 700; }
  .r-alsius { color: #7cb8f0; } .r-ignis { color: #ff8a50; } .r-syrtis { color: #6fd67f; }
  .t4 { color: var(--green); font-weight: 700; } .t3 { color: #a6d36b; font-weight: 700; } .t2 { color: var(--gold); font-weight: 700; } .t0 { color: var(--red); font-weight: 700; }
  ul.why { margin: 4px 0 0; padding-left: 18px; color: var(--muted); font-size: 13px; }
  .grid2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 8px; }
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

    <div class="card plan">
      <h2>Plano de ação — Syrtis</h2>
      <div id="plan"><span class="muted">Carregando…</span></div>
    </div>

    <div class="card">
      <h2>Marcação atual</h2>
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

  function renderPlan(s) {
    const wm = s.wm, b = s.plan.best
    const stateTxt = {
      'need-filler': 'Falta 1 desejo intermediário. Faça um desejo normal ANTES de ' + fmtD(wm.release) + ' para poder pedir WM logo depois desse horário.',
      'need-filler-late': 'Já passou de 7 dias sem desejo intermediário: o próximo desejo precisa ser normal; só o seguinte pode ser WM.',
      'waiting': 'Intermediário feito ✔. O WM libera em ' + fmtD(wm.release) + ' — invadir antes disso não traz o WM.',
      'ready': 'WM liberado ✔: o próximo desejo já pode ser moedas WM.',
    }[wm.state]
    let h = '<h3>1. Desejo de moedas WM</h3>'
      + '<div class="grid2"><div class="step"><span class="muted">Último WM</span><div class="big">' + fmtD(wm.lastWm) + '</div>'
      + '<span class="muted">' + (s.wmManual ? 'marcado no painel' : 'informado por você (padrão)') + '</span></div>'
      + '<div class="step"><span class="muted">Libera por tempo (7 dias)</span><div class="big">' + fmtD(wm.release) + '</div>'
      + '<span class="muted">Desejos de Syrtis depois do WM: ' + wm.wishesAfter.length + '</span></div></div>'
      + '<p>' + stateTxt + '</p>'
    if (s.myWishes.length) {
      h += '<p class="muted">O status oficial não diz qual desejo foi feito. Quando Syrtis pedir WM, marque aqui:</p><div class="row">'
        + s.myWishes.map((t) => '<button class="small" data-wm="' + t + '"' + (Math.abs(t - wm.lastWm) < 60000 ? ' disabled' : '') + '>' + fmtD(t) + (Math.abs(t - wm.lastWm) < 60000 ? ' ✔ WM' : ' foi WM') + '</button>').join('') + '</div>'
    }

    h += '<h3>2. Plano das próximas invasões</h3>'
    if (b) {
      h += '<div class="steps">'
      if (b.filler) {
        h += '<div class="step"><b class="k">Passo 1 — invasão para o desejo intermediário (desejo normal)</b>'
          + '<div class="big">' + winTxt(b.filler) + '</div>'
          + 'Alvo: ' + rn(b.filler.target) + ' · balanço Syrtis ' + tier(b.filler.myTier) + ' x ' + RN[b.filler.target] + ' ' + tier(b.filler.targetTier)
          + '<ul class="why"><li>Dia escolhido pelo menor custo no balanço de Syrtis: cada desejo conta por 10 dias e baixa o balanço (3+ desejos = balanço 0).</li>'
          + '<li>Precisa terminar antes de ' + fmtD(wm.release) + '. Fazer 2 desejos antes disso não adianta para o WM.</li>'
          + '<li>' + (b.filler.fit > 0 ? 'Nesse horário Syrtis costuma ter mais gente on e ' + RN[b.filler.target] + ' menos.' : 'Horário em que ' + RN[b.filler.target] + ' costuma estar menos ativo.') + '</li></ul></div>'
      }
      h += '<div class="step"><b class="k">' + (b.filler ? 'Passo 2' : 'Próximo passo') + ' — invasão para o desejo de moedas WM</b>'
        + '<div class="big">' + winTxt(b.wm) + '</div>'
        + 'Alvo: ' + rn(b.wm.target) + ' · balanço Syrtis ' + tier(b.wm.myTier) + ' x ' + RN[b.wm.target] + ' ' + tier(b.wm.targetTier)
        + '<ul class="why"><li>Primeira boa janela depois da liberação (' + fmtD(wm.release) + '): mantém o ciclo de 7 dias do WM.</li></ul></div>'
      h += '</div>'
      if (s.plan.fillerOptions && s.plan.fillerOptions.length) {
        h += '<p class="muted">Outras opções para o passo 1: ' + s.plan.fillerOptions.map((o) => winTxt(o.filler) + ' (' + RN[o.filler.target] + ')').join(' · ') + '</p>'
      }
      h += '<p class="muted">Próximos ~10 dias com Syrtis em balanço 3 ou 4: sem desejos ' + s.plan.baseline.highHours + ' h · com este plano ' + b.balance.highHours + ' h.</p>'
    } else {
      h += '<p class="muted">Sem dados suficientes para montar o plano agora.</p>'
    }
    h += '<div class="scroll"><table><tr><th>Virada (21:00)</th><th>Syrtis</th><th>Alsius</th><th>Ignis</th><th>Syrtis com o plano</th><th>Alsius</th><th>Ignis</th></tr>'
      + s.plan.timeline.map((r, i) => '<tr><td>' + (i ? fmtD(r.at) : 'Agora') + '</td><td>' + tier(r.base.syrtis) + '</td><td>' + tier(r.base.alsius) + '</td><td>' + tier(r.base.ignis) + '</td>'
        + (r.plan ? '<td>' + tier(r.plan.syrtis) + '</td><td>' + tier(r.plan.alsius) + '</td><td>' + tier(r.plan.ignis) + '</td>' : '<td colspan="3">—</td>') + '</tr>').join('')
      + '</table></div><p class="muted">Balanço: 4 = mais forte (muralha inimiga vulnera em 4/1 min e fica 45 min aberta), 3 = 45 min aberta, 0/2 = regra base.</p>'

    const fw = s.fortWar
    h += '<h3>3. Guerra de fortes</h3>'
      + '<p>Melhores horários para Syrtis: <b>' + fw.hours.map((x) => hh(x.h) + '–' + hh((x.h + 3) % 24)).join('</b>, <b>') + '</b></p>'
      + '<p class="muted">' + (fw.byHistory ? 'Baseado no saldo de fortes tomados − perdidos por Syrtis em cada horário (' + Math.round(fw.histDays) + ' dias de histórico).' : 'Baseado na atividade dos últimos 7 dias: horários em que Syrtis está mais ativo em relação aos inimigos. Com mais dias de histórico (3+), passa a usar o saldo real de fortes tomados.') + '</p>'
      + '<div class="steps">' + fw.targets.map((t, i) => '<div class="step"><b class="k">' + (i + 1) + '. ' + esc(t.name) + '</b> — hoje com ' + rn(t.owner) + (t.home !== 'syrtis' ? ' · área de ' + RN[t.home] : '') + '<ul class="why">' + t.why.map((w) => '<li>' + esc(w) + '</li>').join('') + '</ul></div>').join('') + '</div>'
    h += '<h3>4. Muralhas</h3><div class="grid2">' + fw.walls.map((w) =>
      '<div class="step"><b>Muralha de ' + rn(w.realm) + '</b><br>Castelo: ' + esc(w.castle ? w.castle.name : '?') + ' com ' + rn(w.castle ? w.castle.owner : '?')
      + '<br>Fortes: ' + w.forts.map((f) => esc(f.name.replace('Fort ', '')) + ' (' + RN[f.owner] + ')').join(', ')
      + '<ul class="why"><li>Para vulnerar: Syrtis com o castelo + fortes de ' + RN[w.realm] + ' fora das mãos dele (com qualquer reino).</li>'
      + '<li>Com o balanço atual de Syrtis (' + fw.myTier + '): 1 forte → ~' + w.minutes.one + ' min; 2 fortes → ~' + w.minutes.two + ' min; aberta por ' + w.minutes.open + ' min.</li>'
      + '<li>Hoje ' + w.fortsOut + ' de 2 fortes já estão fora de ' + RN[w.realm] + (w.haveCastle ? ' e o castelo é nosso: a contagem já roda!' : '; falta o castelo.') + '</li></ul></div>').join('') + '</div>'
    const th = fw.threat
    h += '<p>Ameaça à muralha de Syrtis: <b>' + esc(th.level) + '</b>' + (th.lost.length ? ' — fortes perdidos: ' + th.lost.map((f) => esc(f.name) + ' (' + RN[f.owner] + ')').join(', ') : '') + (th.castleOwner !== 'syrtis' ? ' — castelo com ' + rn(th.castleOwner) + '!' : '') + '</p>'
    if (s.insights.length) h += '<h3>5. Leitura rápida</h3><ul class="why">' + s.insights.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul>'
    h += '<p class="muted">Dados do monitor: ' + fmtD(s.generatedAt ? Date.parse(s.generatedAt) : 0) + '. Horários em Brasília. As janelas são estimativas pela atividade e pelo balanço; confirme com a call do reino.</p>'
    $('plan').innerHTML = h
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
