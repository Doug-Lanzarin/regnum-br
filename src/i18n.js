// Tradução do site: português (padrão), inglês e espanhol.
// O texto em português é a própria chave: t('Próximo épico') → 'Next epic' em inglês.
// Linhas com números usam '#' no dicionário: 'Vida +#' cobre 'Vida +200', 'Vida +125'...
// O idioma vem da escolha do usuário (salva no navegador) ou, sem escolha, do idioma do aparelho.
// Trocar o idioma recarrega a página: assim datas, dados e textos já nascem no idioma certo.

import { createElement, Fragment } from 'react'
import EN from './i18n/en.js'
import ES from './i18n/es.js'

export const LANGS = [
  { id: 'pt', label: 'PT', name: 'Português' },
  { id: 'en', label: 'EN', name: 'English' },
  { id: 'es', label: 'ES', name: 'Español' },
]
const KEY = 'regnum-br:lang'
const DICTS = { en: EN, es: ES }

function detect() {
  try {
    const saved = localStorage.getItem(KEY)
    if (LANGS.some((l) => l.id === saved)) return saved
  } catch {
    /* sem armazenamento */
  }
  const prefs = typeof navigator !== 'undefined' ? (navigator.languages?.length ? navigator.languages : [navigator.language]) : []
  for (const p of prefs) {
    const code = String(p ?? '').slice(0, 2).toLowerCase()
    if (code === 'pt' || code === 'en' || code === 'es') return code
  }
  return 'pt'
}

export const LANG = detect()
/** Locale para datas e números (inglês em 24 h, no formato dia/mês, como o resto do site) */
export const LOCALE = { pt: 'pt-BR', en: 'en-GB', es: 'es-ES' }[LANG]
const DICT = DICTS[LANG] ?? null

if (typeof document !== 'undefined') document.documentElement.lang = LOCALE

export function setLang(id) {
  try {
    localStorage.setItem(KEY, id)
  } catch {
    /* sem armazenamento: vale só até recarregar */
  }
  window.location.reload()
}

const fill = (s, vars) => (vars ? s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] ?? m)) : s)
const NUM = /\d+(?:[.,]\d+)*/g

/** Traduz um texto em português. `vars` preenche {nome} no texto. */
export function t(pt, vars) {
  if (pt == null) return pt
  const s = String(pt)
  if (!DICT) return fill(s, vars)
  const hit = DICT[s]
  if (hit != null) return fill(hit, vars)
  // mesma frase com outros números: 'Vida +200' → chave 'Vida +#'
  const nums = s.match(NUM)
  if (nums) {
    const tpl = DICT[s.replace(NUM, '#')]
    if (tpl != null) {
      let i = 0
      return fill(tpl.replace(/#/g, () => nums[i++] ?? '#'), vars)
    }
  }
  return fill(s, vars)
}

/** Igual a t(), mas aceita <b>…</b> no texto e devolve elementos React */
export function tb(pt, vars) {
  const s = t(pt, vars)
  const parts = s.split(/<b>(.*?)<\/b>/g)
  if (parts.length === 1) return s
  return createElement(
    Fragment,
    null,
    ...parts.map((p, i) => (i % 2 ? createElement('b', { key: i }, p) : p)),
  )
}

/** Mensagens dos logs da guerra (o monitor escreve em português) */
const WAR_PATTERNS = {
  en: [
    [/^(\w+) capturou (.+) \(de (\w+)\)$/, '$1 captured $2 (from $3)'],
    [/^(\w+) recuperou (.+) \(estava com (\w+)\)$/, '$1 recovered $2 (held by $3)'],
    [/^Relíquia de (.+?) \((\w+)\) saiu do altar — em trânsito$/, '$1 relic ($2) left the altar — in transit'],
    [/^Relíquia de (.+?) \((\w+)\) voltou ao altar$/, '$1 relic ($2) returned to the altar'],
    [/A Battlezone encerrou\. Volta às (\d+)h de amanhã \(Brasília\)/, 'The Battlezone has closed. It reopens tomorrow at $1:00 (Brasília)'],
    [/A Battlezone encerrou\. Volta às (\d+)h de hoje \(Brasília\)/, 'The Battlezone has closed. It reopens today at $1:00 (Brasília)'],
    [/A Battlezone está ATIVA! Encerra às (\d+)h \(Brasília\)/, 'The Battlezone is ACTIVE! It closes at $1:00 (Brasília)'],
  ],
  es: [
    [/^(\w+) capturou (.+) \(de (\w+)\)$/, '$1 capturó $2 (de $3)'],
    [/^(\w+) recuperou (.+) \(estava com (\w+)\)$/, '$1 recuperó $2 (estaba en manos de $3)'],
    [/^Relíquia de (.+?) \((\w+)\) saiu do altar — em trânsito$/, 'La reliquia de $1 ($2) salió del altar — en tránsito'],
    [/^Relíquia de (.+?) \((\w+)\) voltou ao altar$/, 'La reliquia de $1 ($2) volvió al altar'],
    [/A Battlezone encerrou\. Volta às (\d+)h de amanhã \(Brasília\)/, 'La Battlezone terminó. Vuelve mañana a las $1:00 (Brasilia)'],
    [/A Battlezone encerrou\. Volta às (\d+)h de hoje \(Brasília\)/, 'La Battlezone terminó. Vuelve hoy a las $1:00 (Brasilia)'],
    [/A Battlezone está ATIVA! Encerra às (\d+)h \(Brasília\)/, '¡La Battlezone está ACTIVA! Termina a las $1:00 (Brasilia)'],
  ],
}
// palavras soltas, para mensagens que ainda não têm frase pronta acima
const WAR_WORDS = {
  en: [
    [/\bcapturou\b/g, 'captured'], [/\brecuperou\b/g, 'recovered'], [/\broubou\b/g, 'stole'],
    [/\bfez um desejo do dragão\b/g, 'made a dragon wish'], [/\bdesejo do dragão\b/gi, 'dragon wish'],
    [/\bgema\b/gi, 'gem'], [/\bgemas\b/gi, 'gems'], [/\bRelíquia\b/g, 'Relic'], [/\brelíquia\b/g, 'relic'],
    [/\bInvasão\b/gi, 'Invasion'], [/\bfonte oficial\b/gi, 'official source'], [/\bfora do ar\b/g, 'offline'],
    [/\bvoltou\b/g, 'is back'], [/\bnormalizada\b/g, 'back to normal'], [/\bestava com\b/g, 'held by'],
    [/\(de (\w+)\)/g, '(from $1)'], [/\bem trânsito\b/g, 'in transit'], [/\bno altar\b/g, 'at the altar'],
  ],
  es: [
    [/\bcapturou\b/g, 'capturó'], [/\brecuperou\b/g, 'recuperó'], [/\broubou\b/g, 'robó'],
    [/\bfez um desejo do dragão\b/g, 'pidió un deseo al dragón'], [/\bdesejo do dragão\b/gi, 'deseo del dragón'],
    [/\bgema\b/gi, 'gema'], [/\bRelíquia\b/g, 'Reliquia'], [/\brelíquia\b/g, 'reliquia'],
    [/\bInvasão\b/gi, 'Invasión'], [/\bfonte oficial\b/gi, 'fuente oficial'], [/\bfora do ar\b/g, 'caída'],
    [/\bvoltou\b/g, 'volvió'], [/\bnormalizada\b/g, 'normalizada'], [/\bestava com\b/g, 'estaba en manos de'],
    [/\bem trânsito\b/g, 'en tránsito'], [/\bno altar\b/g, 'en el altar'],
  ],
}
export function tWar(msg) {
  if (LANG === 'pt' || !msg) return msg
  for (const [re, out] of WAR_PATTERNS[LANG]) if (re.test(msg)) return msg.replace(re, out)
  let s = msg
  for (const [re, out] of WAR_WORDS[LANG]) s = s.replace(re, out)
  return s
}

/** "20h" / "20h30" em português e espanhol; "20:00" em inglês */
export function hourText(h, m) {
  const hh = Number(h)
  if (LANG === 'en') return `${String(hh).padStart(2, '0')}:${m}`
  return m === '00' ? `${hh}h` : `${hh}h${m}`
}
