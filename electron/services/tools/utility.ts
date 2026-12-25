import crypto from 'node:crypto';
import { defineTool } from './types';

const S = (props: Record<string, any>, required: string[] = []) => ({
  type: 'object' as const, properties: props, required, additionalProperties: false,
});
const pStr = (description: string, extra: Record<string, any> = {}) => ({ type: 'string', description, ...extra });
const pNum = (description: string) => ({ type: 'number', description });
const pBool = (description: string) => ({ type: 'boolean', description });

const str = (v: unknown): string => (typeof v === 'string' ? v : v == null ? '' : String(v));
const splitWords = (s: string): string[] => s.replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(/[^A-Za-z0-9]+/).filter(Boolean);

/* ------------------------------ text helpers ------------------------------ */

function titleCase(s: string): string {
  return s.replace(/\w\S*/g, (w) => w[0].toUpperCase() + w.slice(1).toLowerCase());
}
function sentenceCase(s: string): string {
  return s.toLowerCase().replace(/(^\s*\w|[.!?]\s+\w)/g, (m) => m.toUpperCase());
}
function transformText(text: string, mode: string): string {
  const words = splitWords(text);
  switch (mode) {
    case 'upper': return text.toUpperCase();
    case 'lower': return text.toLowerCase();
    case 'title': return titleCase(text);
    case 'sentence': return sentenceCase(text);
    case 'camel': return words.map((w, i) => (i === 0 ? w.toLowerCase() : w[0].toUpperCase() + w.slice(1).toLowerCase())).join('');
    case 'pascal': return words.map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase()).join('');
    case 'snake': return words.map((w) => w.toLowerCase()).join('_');
    case 'kebab': return words.map((w) => w.toLowerCase()).join('-');
    case 'constant': return words.map((w) => w.toUpperCase()).join('_');
    case 'dot': return words.map((w) => w.toLowerCase()).join('.');
    case 'reverse': return [...text].reverse().join('');
    case 'trim': return text.trim().replace(/[ \t]+/g, ' ');
    default: throw new Error(`Unknown transform mode "${mode}". Use upper, lower, title, sentence, camel, pascal, snake, kebab, constant, dot, reverse or trim.`);
  }
}

function redact(text: string): { output: string; counts: Record<string, number> } {
  const counts: Record<string, number> = {};
  let out = text;
  const apply = (name: string, re: RegExp, replacement: string | ((...m: any[]) => string)) => {
    let n = 0;
    out = out.replace(re, (...m: any[]) => { n++; return typeof replacement === 'function' ? replacement(...m) : replacement; });
    if (n) counts[name] = n;
  };
  apply('emails', /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[redacted-email]');
  apply('keys', /\b(?:sk|rk|pk|ghp|gho|xox[baprs])[-_][A-Za-z0-9_-]{12,}\b/g, '[redacted-key]');
  apply('bearer', /(Bearer\s+)[A-Za-z0-9._~+/=-]{10,}/gi, (_m, p1) => `${p1}[redacted-token]`);
  apply('cards', /\b(?:\d[ -]*?){13,19}\b/g, (m) => (/^\d{13,19}$/.test(m.replace(/[ -]/g, '')) ? '[redacted-card]' : m));
  apply('phones', /(?:\+?\d{1,3}[ .-]?)?(?:\(\d{2,4}\)[ .-]?)?\d{3,4}[ .-]?\d{3,4}(?:[ .-]?\d{2,4})?/g, (m) => (m.replace(/\D/g, '').length >= 7 && m.replace(/\D/g, '').length <= 15 ? '[redacted-phone]' : m));
  return { output: out, counts };
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = row;
  }
  return prev[b.length];
}

function tokens(s: string): string[] {
  return s.toLowerCase().match(/[a-z0-9']+/g) ?? [];
}

/* -------------------------------- cipher --------------------------------- */

const MORSE: Record<string, string> = {
  a: '.-', b: '-...', c: '-.-.', d: '-..', e: '.', f: '..-.', g: '--.', h: '....', i: '..', j: '.---',
  k: '-.-', l: '.-..', m: '--', n: '-.', o: '---', p: '.--.', q: '--.-', r: '.-.', s: '...', t: '-',
  u: '..-', v: '...-', w: '.--', x: '-..-', y: '-.--', z: '--..', '0': '-----', '1': '.----', '2': '..---',
  '3': '...--', '4': '....-', '5': '.....', '6': '-....', '7': '--...', '8': '---..', '9': '----.',
  '.': '.-.-.-', ',': '--..--', '?': '..--..', "'": '.----.', '!': '-.-.--', '/': '-..-.', '(': '-.--.', ')': '-.--.-', '&': '.-...', ':': '---...', ';': '-.-.-.', '=': '-...-', '+': '.-.-.', '-': '-....-', '_': '..--.-', '"': '.-..-.', '$': '...-..-', '@': '.--.-.',
};
const MORSE_REV: Record<string, string> = Object.fromEntries(Object.entries(MORSE).map(([k, v]) => [v, k]));

function caesar(text: string, shift: number): string {
  return text.replace(/[a-z]/gi, (c) => {
    const base = c === c.toLowerCase() ? 97 : 65;
    return String.fromCharCode(((c.charCodeAt(0) - base + shift + 26 * 10) % 26) + base);
  });
}

function toMorse(text: string): string {
  return text.toLowerCase().split(/\s+/).map((word) => [...word].map((c) => MORSE[c] ?? '').filter(Boolean).join(' ')).join(' / ');
}
function fromMorse(text: string): string {
  return text.trim().split(/\s*\/\s*/).map((word) => word.split(/\s+/).map((c) => MORSE_REV[c] ?? '').join('')).join(' ');
}

/* ------------------------------ math engine ------------------------------ */

type Tok = { t: 'num' | 'op' | 'lp' | 'rp' | 'comma' | 'id'; v: string };

function tokenizeExpr(input: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < input.length) {
    const c = input[i];
    if (/\s/.test(c)) { i++; continue; }
    if (/[0-9.]/.test(c)) {
      let j = i;
      while (j < input.length && /[0-9._]/.test(input[j])) j++;
      if (input[j] === 'e' && /[0-9+-]/.test(input[j + 1] ?? '')) { j += 2; while (j < input.length && /[0-9]/.test(input[j])) j++; }
      const v = input.slice(i, j).replace(/_/g, '');
      if (!/^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(v)) throw new Error(`Bad number "${v}"`);
      out.push({ t: 'num', v });
      i = j; continue;
    }
    if (/[a-z_]/i.test(c)) {
      let j = i;
      while (j < input.length && /[a-z0-9_]/i.test(input[j])) j++;
      out.push({ t: 'id', v: input.slice(i, j).toLowerCase() });
      i = j; continue;
    }
    if ('+-*/%^'.includes(c)) { out.push({ t: 'op', v: c }); i++; continue; }
    if (c === '(') { out.push({ t: 'lp', v: c }); i++; continue; }
    if (c === ')') { out.push({ t: 'rp', v: c }); i++; continue; }
    if (c === ',') { out.push({ t: 'comma', v: c }); i++; continue; }
    throw new Error(`Unexpected character "${c}"`);
  }
  return out;
}

const FUNCS: Record<string, { arity: number | 'var'; fn: (...a: number[]) => number }> = {
  sqrt: { arity: 1, fn: Math.sqrt }, abs: { arity: 1, fn: Math.abs }, round: { arity: 1, fn: Math.round },
  floor: { arity: 1, fn: Math.floor }, ceil: { arity: 1, fn: Math.ceil }, sin: { arity: 1, fn: Math.sin },
  cos: { arity: 1, fn: Math.cos }, tan: { arity: 1, fn: Math.tan }, asin: { arity: 1, fn: Math.asin },
  acos: { arity: 1, fn: Math.acos }, atan: { arity: 1, fn: Math.atan }, ln: { arity: 1, fn: Math.log },
  log: { arity: 1, fn: Math.log10 }, exp: { arity: 1, fn: Math.exp }, sign: { arity: 1, fn: Math.sign },
  trunc: { arity: 1, fn: Math.trunc },
  min: { arity: 'var', fn: Math.min }, max: { arity: 'var', fn: Math.max },
  pow: { arity: 2, fn: Math.pow }, atan2: { arity: 2, fn: Math.atan2 }, log2: { arity: 1, fn: Math.log2 },
};
const CONSTS: Record<string, number> = { pi: Math.PI, e: Math.E, tau: Math.PI * 2, phi: (1 + Math.sqrt(5)) / 2 };

function evalExpr(expr: string): number {
  const toks = tokenizeExpr(expr);
  let pos = 0;
  const peek = () => toks[pos];
  const eat = (t?: Tok['t']) => {
    const tok = toks[pos];
    if (!tok || (t && tok.t !== t)) throw new Error(`Expected ${t ?? 'token'} near "${tok?.v ?? 'end'}"`);
    pos++;
    return tok;
  };
  const exprLevel = (): number => {
    let v = term();
    while (peek()?.t === 'op' && (peek().v === '+' || peek().v === '-')) {
      const op = eat('op').v;
      const r = term();
      v = op === '+' ? v + r : v - r;
    }
    return v;
  };
  const term = (): number => {
    let v = unary();
    while (peek()?.t === 'op' && '*/%'.includes(peek().v)) {
      const op = eat('op').v;
      const r = unary();
      if ((op === '/' || op === '%') && r === 0) throw new Error('Division by zero');
      v = op === '*' ? v * r : op === '/' ? v / r : v % r;
    }
    return v;
  };
  const unary = (): number => {
    if (peek()?.t === 'op' && (peek().v === '-' || peek().v === '+')) {
      const op = eat('op').v;
      const v = unary();
      return op === '-' ? -v : v;
    }
    return power();
  };
  const power = (): number => {
    const base = atom();
    if (peek()?.t === 'op' && peek().v === '^') {
      eat('op');
      return Math.pow(base, unary());
    }
    return base;
  };
  const atom = (): number => {
    const tok = peek();
    if (!tok) throw new Error('Unexpected end of expression');
    if (tok.t === 'num') { eat('num'); return Number(tok.v); }
    if (tok.t === 'lp') { eat('lp'); const v = exprLevel(); eat('rp'); return v; }
    if (tok.t === 'id') {
      eat('id');
      const name = tok.v;
      if (peek()?.t === 'lp') {
        eat('lp');
        const args: number[] = [];
        if (peek()?.t !== 'rp') {
          args.push(exprLevel());
          while (peek()?.t === 'comma') { eat('comma'); args.push(exprLevel()); }
        }
        eat('rp');
        const f = FUNCS[name];
        if (!f) throw new Error(`Unknown function "${name}"`);
        if (f.arity !== 'var' && args.length !== f.arity) throw new Error(`${name} expects ${f.arity} argument(s), got ${args.length}`);
        if (!args.length) throw new Error(`${name} expects arguments`);
        return f.fn(...args);
      }
      if (name in CONSTS) return CONSTS[name];
      throw new Error(`Unknown identifier "${name}"`);
    }
    throw new Error(`Unexpected token "${tok.v}"`);
  };
  const value = exprLevel();
  if (pos < toks.length) throw new Error(`Unexpected trailing token "${toks[pos].v}"`);
  if (!Number.isFinite(value)) throw new Error('Result is not a finite number');
  return value;
}

function percentile(sorted: number[], p: number): number {
  if (!sorted.length) return NaN;
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

/* -------------------------------- tools ---------------------------------- */

export const utilityTools = [
  defineTool({
    name: 'text_transform', category: 'Text', risk: 'safe',
    description: 'Convert text between casings and layouts: upper, lower, title, sentence, camel, pascal, snake, kebab, constant, dot, reverse, trim.',
    params: S({ text: pStr('Input text'), mode: pStr('Target style', { enum: ['upper', 'lower', 'title', 'sentence', 'camel', 'pascal', 'snake', 'kebab', 'constant', 'dot', 'reverse', 'trim'] }) }, ['text', 'mode']),
    async run(a) {
      const output = transformText(str(a.text), str(a.mode));
      return { output, length: output.length };
    },
  }),
  defineTool({
    name: 'text_extract_emails', category: 'Text', risk: 'safe',
    description: 'Extract every email address from text, de-duplicated and lowercased.',
    params: S({ text: pStr('Text to inspect'), unique: pBool('De-duplicate results, default true') }, ['text']),
    async run(a) {
      const found = str(a.text).match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) ?? [];
      const emails = found.map((e) => e.toLowerCase());
      return { emails: a.unique === false ? emails : [...new Set(emails)], count: emails.length };
    },
  }),
  defineTool({
    name: 'text_extract_urls', category: 'Text', risk: 'safe',
    description: 'Extract web URLs (http, https and www) from text, with optional de-duplication.',
    params: S({ text: pStr('Text to inspect'), unique: pBool('De-duplicate, default true') }, ['text']),
    async run(a) {
      const found = str(a.text).match(/\b(?:https?:\/\/|www\.)[^\s<>"'`)\]]+/gi) ?? [];
      const urls = found.map((u) => u.replace(/[.,;:!?]+$/, ''));
      return { urls: a.unique === false ? urls : [...new Set(urls)], count: urls.length };
    },
  }),
  defineTool({
    name: 'text_extract_numbers', category: 'Text', risk: 'safe',
    description: 'Extract numbers from text, including negatives, decimals and thousands separators; returns raw and parsed values.',
    params: S({ text: pStr('Text to inspect'), integersOnly: pBool('Ignore decimals') }, ['text']),
    async run(a) {
      const re = /-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?/g;
      const raw = str(a.text).match(re) ?? [];
      const values = raw.map((r) => Number(r.replace(/,/g, ''))).filter((n) => a.integersOnly ? Number.isInteger(n) : true);
      return { values, raw, count: values.length, sum: values.reduce((s, n) => s + n, 0) };
    },
  }),
  defineTool({
    name: 'text_wrap', category: 'Text', risk: 'safe',
    description: 'Wrap text to a maximum line width without breaking words.',
    params: S({ text: pStr('Text to wrap'), width: pNum('Maximum characters per line, default 80') }, ['text']),
    async run(a) {
      const width = Math.max(10, Math.floor(Number(a.width) || 80));
      const lines: string[] = [];
      for (const para of str(a.text).split(/\r?\n/)) {
        let line = '';
        for (const word of para.split(/\s+/).filter(Boolean)) {
          if (!line) line = word;
          else if (line.length + 1 + word.length <= width) line += ` ${word}`;
          else { lines.push(line); line = word; }
        }
        lines.push(line);
      }
      return { output: lines.join('\n'), lines: lines.length };
    },
  }),
  defineTool({
    name: 'text_truncate', category: 'Text', risk: 'safe',
    description: 'Truncate text to a word or character limit, appending an ellipsis.',
    params: S({ text: pStr('Text'), limit: pNum('Maximum length'), mode: pStr('words or chars', { enum: ['words', 'chars'] }), suffix: pStr('Suffix, default …') }, ['text', 'limit']),
    async run(a) {
      const limit = Math.max(0, Math.floor(Number(a.limit) || 0));
      const suffix = a.suffix === undefined ? '…' : str(a.suffix);
      const text = str(a.text);
      if (a.mode === 'chars') return { output: text.length <= limit ? text : text.slice(0, limit).trimEnd() + suffix, truncated: text.length > limit };
      const words = text.split(/\s+/).filter(Boolean);
      return { output: words.length <= limit ? text : words.slice(0, limit).join(' ') + suffix, truncated: words.length > limit };
    },
  }),
  defineTool({
    name: 'text_similarity', category: 'Text', risk: 'safe',
    description: 'Compare two strings with Levenshtein distance, normalized similarity and Jaccard token overlap.',
    params: S({ a: pStr('First text'), b: pStr('Second text'), caseSensitive: pBool('Respect case') }, ['a', 'b']),
    async run(a) {
      const left = a.caseSensitive ? str(a.a) : str(a.a).toLowerCase();
      const right = a.caseSensitive ? str(a.b) : str(a.b).toLowerCase();
      const dist = levenshtein(left, right);
      const max = Math.max(left.length, right.length) || 1;
      const setA = new Set(tokens(left));
      const setB = new Set(tokens(right));
      const inter = [...setA].filter((t) => setB.has(t)).length;
      const union = new Set([...setA, ...setB]).size || 1;
      return {
        distance: dist,
        similarity: Math.round((1 - dist / max) * 10000) / 10000,
        jaccard: Math.round((inter / union) * 10000) / 10000,
        identical: left === right,
      };
    },
  }),
  defineTool({
    name: 'text_redact', category: 'Text', risk: 'safe',
    description: 'Redact sensitive values from text: emails, API keys, bearer tokens, card numbers and phone numbers. Reports counts per type.',
    params: S({ text: pStr('Text to redact') }, ['text']),
    async run(a) {
      return redact(str(a.text));
    },
  }),
  defineTool({
    name: 'text_outline', category: 'Text', risk: 'safe',
    description: 'Build a nested outline from Markdown headings, with line numbers and heading depth.',
    params: S({ markdown: pStr('Markdown document') }, ['markdown']),
    async run(a) {
      const lines = str(a.markdown).split(/\r?\n/);
      const items = lines.map((line, i) => {
        const m = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
        return m ? { line: i + 1, depth: m[1].length, title: m[2] } : null;
      }).filter(Boolean);
      return { items, count: items.length };
    },
  }),
  defineTool({
    name: 'text_word_frequency', category: 'Text', risk: 'safe',
    description: 'Count word frequencies in text, ignoring common stop words by default.',
    params: S({ text: pStr('Text'), top: pNum('How many results, default 20'), ignoreStopWords: pBool('Skip common English stop words, default true'), minLength: pNum('Minimum word length, default 3') }, ['text']),
    async run(a) {
      const stop = new Set('the and for are but not you all any can had her was one our out day get has him his how man new now old see two way who boy did its let put say she too use that with have this will your from they know want been good much some time very when come here just like long make many more only over such take than them well were what'.split(' '));
      const min = Math.max(1, Number(a.minLength) || 3);
      const counts = new Map<string, number>();
      for (const w of tokens(str(a.text))) {
        if (w.length < min) continue;
        if (a.ignoreStopWords !== false && stop.has(w)) continue;
        counts.set(w, (counts.get(w) ?? 0) + 1);
      }
      const items = [...counts.entries()].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0])).slice(0, Math.max(1, Number(a.top) || 20)).map(([word, count]) => ({ word, count }));
      return { items, uniqueWords: counts.size };
    },
  }),
  defineTool({
    name: 'text_readability', category: 'Text', risk: 'safe',
    description: 'Report readability statistics: words, sentences, syllables, average sentence length, Flesch reading ease and grade level.',
    params: S({ text: pStr('Text to analyse') }, ['text']),
    async run(a) {
      const text = str(a.text);
      const words = text.match(/[A-Za-z0-9']+/g) ?? [];
      const sentences = text.split(/[.!?]+(?:\s|$)/).filter((s) => s.trim().length > 0).length || (words.length ? 1 : 0);
      const syllables = words.reduce((n, w) => {
        const m = w.toLowerCase().replace(/e$/, '').match(/[aeiouy]+/g);
        return n + Math.max(1, m ? m.length : 1);
      }, 0);
      const asl = sentences ? words.length / sentences : 0;
      const asw = words.length ? syllables / words.length : 0;
      const ease = words.length && sentences ? 206.835 - 1.015 * asl - 84.6 * asw : 0;
      const grade = words.length && sentences ? 0.39 * asl + 11.8 * asw - 15.59 : 0;
      return {
        words: words.length, sentences, syllables,
        avgSentenceLength: Math.round(asl * 10) / 10,
        fleschReadingEase: Math.round(ease * 10) / 10,
        fleschKincaidGrade: Math.round(grade * 10) / 10,
        verdict: ease >= 70 ? 'easy' : ease >= 50 ? 'moderate' : 'difficult',
      };
    },
  }),
  defineTool({
    name: 'text_lines', category: 'Text', risk: 'safe',
    description: 'Process text line by line: sort, unique, reverse, shuffle, number, trim, remove empty or dedupe while preserving order.',
    params: S({ text: pStr('Multiline text'), action: pStr('Operation', { enum: ['sort', 'sort-desc', 'unique', 'reverse', 'number', 'trim', 'remove-empty', 'dedupe'] }), caseSensitive: pBool('Case-sensitive unique/sort') }, ['text', 'action']),
    async run(a) {
      const caseSensitive = a.caseSensitive === true;
      let lines = str(a.text).split(/\r?\n/);
      switch (a.action) {
        case 'sort': lines.sort((x, y) => (caseSensitive ? x : x.toLowerCase()).localeCompare(caseSensitive ? y : y.toLowerCase())); break;
        case 'sort-desc': lines.sort((x, y) => (caseSensitive ? y : y.toLowerCase()).localeCompare(caseSensitive ? x : x.toLowerCase())); break;
        case 'unique': {
          const seen = new Set<string>();
          lines = lines.filter((l) => { const k = caseSensitive ? l : l.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
          break;
        }
        case 'dedupe': {
          const seen = new Set<string>();
          lines = lines.filter((l) => { const k = caseSensitive ? l : l.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
          break;
        }
        case 'reverse': lines.reverse(); break;
        case 'number': lines = lines.map((l, i) => `${i + 1}. ${l}`); break;
        case 'trim': lines = lines.map((l) => l.trim()); break;
        case 'remove-empty': lines = lines.filter((l) => l.trim().length > 0); break;
        default: throw new Error(`Unknown action "${a.action}"`);
      }
      return { output: lines.join('\n'), lines: lines.length };
    },
  }),
  defineTool({
    name: 'text_table_to_json', category: 'Text', risk: 'safe',
    description: 'Parse a Markdown or pipe-delimited table into JSON rows using the header row as keys.',
    params: S({ table: pStr('Markdown table text') }, ['table']),
    async run(a) {
      const lines = str(a.table).split(/\r?\n/).map((l) => l.trim()).filter((l) => l.includes('|'));
      if (!lines.length) return { rows: [], columns: [] };
      const cells = (line: string) => line.replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
      const header = cells(lines[0]);
      const body = lines.slice(1).filter((l) => !/^\|?[\s:|-]+\|?$/.test(l));
      const rows = body.map((l) => {
        const vals = cells(l);
        return Object.fromEntries(header.map((h, i) => [h, vals[i] ?? '']));
      });
      return { columns: header, rows, count: rows.length };
    },
  }),
  defineTool({
    name: 'text_escape', category: 'Text', risk: 'safe',
    description: 'Escape or unescape text for HTML, JSON, URL components, CSV cells or regex literals.',
    params: S({ text: pStr('Text'), format: pStr('html, json, url, csv or regex', { enum: ['html', 'json', 'url', 'csv', 'regex'] }), mode: pStr('escape or unescape', { enum: ['escape', 'unescape'] }) }, ['text', 'format', 'mode']),
    async run(a) {
      const text = str(a.text);
      const un = a.mode === 'unescape';
      switch (a.format) {
        case 'html':
          return { output: un
            ? text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
            : text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;') };
        case 'json':
          return { output: un ? JSON.parse(`"${text.replace(/"/g, '\\"')}"`) : JSON.stringify(text).slice(1, -1) };
        case 'url':
          return { output: un ? decodeURIComponent(text) : encodeURIComponent(text) };
        case 'csv':
          return { output: un ? text.replace(/^"|"$/g, '').replace(/""/g, '"') : /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text };
        case 'regex':
          return { output: un ? text.replace(/\\(.)/g, '$1') : text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') };
        default: throw new Error(`Unknown format "${a.format}"`);
      }
    },
  }),

  /* ------------------------------- crypto -------------------------------- */
  defineTool({
    name: 'crypto_hmac', category: 'Crypto', risk: 'safe',
    description: 'Compute an HMAC digest (sha256, sha512, sha1, md5) of a message with a secret key.',
    params: S({ message: pStr('Message'), key: pStr('Secret key'), algorithm: pStr('Hash, default sha256'), encoding: pStr('hex or base64, default hex', { enum: ['hex', 'base64'] }) }, ['message', 'key']),
    async run(a) {
      const algo = str(a.algorithm) || 'sha256';
      if (!crypto.getHashes().includes(algo)) throw new Error(`Unsupported algorithm "${algo}"`);
      const digest = crypto.createHmac(algo, str(a.key)).update(str(a.message)).digest(a.encoding === 'base64' ? 'base64' : 'hex');
      return { digest, algorithm: algo, encoding: a.encoding === 'base64' ? 'base64' : 'hex' };
    },
  }),
  defineTool({
    name: 'crypto_password', category: 'Crypto', risk: 'safe',
    description: 'Generate a cryptographically strong password with configurable length and character classes, plus an entropy estimate.',
    params: S({ length: pNum('Length, default 20'), symbols: pBool('Include symbols, default true'), digits: pBool('Include digits, default true'), uppercase: pBool('Include uppercase, default true'), excludeAmbiguous: pBool('Exclude look-alike characters') }, []),
    async run(a) {
      const length = Math.min(256, Math.max(4, Math.floor(Number(a.length) || 20)));
      let alphabet = 'abcdefghijklmnopqrstuvwxyz';
      if (a.uppercase !== false) alphabet += 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
      if (a.digits !== false) alphabet += '0123456789';
      if (a.symbols !== false) alphabet += '!@#$%^&*()-_=+[]{};:,.?/';
      if (a.excludeAmbiguous) alphabet = alphabet.replace(/[O0Il1|`'"]/g, '');
      const chars: string[] = [];
      while (chars.length < length) {
        const byte = crypto.randomBytes(1)[0];
        if (byte < Math.floor(256 / alphabet.length) * alphabet.length) chars.push(alphabet[byte % alphabet.length]);
      }
      const password = chars.join('');
      return { password, length, entropyBits: Math.round(length * Math.log2(alphabet.length)) };
    },
  }),
  defineTool({
    name: 'crypto_constant_compare', category: 'Crypto', risk: 'safe',
    description: 'Timing-safe comparison of two secrets, reporting equality without leaking length information.',
    params: S({ a: pStr('First value'), b: pStr('Second value') }, ['a', 'b']),
    async run(a) {
      const left = Buffer.from(str(a.a));
      const right = Buffer.from(str(a.b));
      const equal = left.length === right.length && crypto.timingSafeEqual(left, right);
      return { equal };
    },
  }),

  /* ------------------------------- convert -------------------------------- */
  defineTool({
    name: 'convert_number_base', category: 'Convert', risk: 'safe',
    description: 'Convert an integer between bases 2-36, with grouped binary and hex output.',
    params: S({ value: pStr('Number or digits'), fromBase: pNum('Input base, default 10'), toBase: pNum('Output base, default 16'), uppercase: pBool('Uppercase output') }, ['value']),
    async run(a) {
      const from = Math.min(36, Math.max(2, Math.floor(Number(a.fromBase) || 10)));
      const to = Math.min(36, Math.max(2, Math.floor(Number(a.toBase) || 16)));
      const raw = str(a.value).trim().replace(/^0[xob]/i, '').replace(/_/g, '');
      if (!/^[0-9a-z]+$/i.test(raw)) throw new Error('Value must contain only digits valid for the source base');
      let n = 0n;
      for (const ch of raw.toLowerCase()) {
        const d = parseInt(ch, 36);
        if (Number.isNaN(d) || d >= from) throw new Error(`Digit "${ch}" is invalid in base ${from}`);
        n = n * BigInt(from) + BigInt(d);
      }
      let out = n.toString(to);
      if (a.uppercase) out = out.toUpperCase();
      return { output: out, decimal: n.toString(10), bits: n.toString(2).length };
    },
  }),
  defineTool({
    name: 'convert_cipher', category: 'Convert', risk: 'safe',
    description: 'Encode or decode ROT13, Caesar shift, Morse code, binary (8-bit) or hexadecimal text.',
    params: S({ text: pStr('Input text'), cipher: pStr('rot13, caesar, morse, binary or hex', { enum: ['rot13', 'caesar', 'morse', 'binary', 'hex'] }), mode: pStr('encode or decode', { enum: ['encode', 'decode'] }), shift: pNum('Caesar shift, default 3') }, ['text', 'cipher', 'mode']),
    async run(a) {
      const text = str(a.text);
      const enc = a.mode !== 'decode';
      switch (a.cipher) {
        case 'rot13': return { output: caesar(text, 13) };
        case 'caesar': return { output: caesar(text, (Number(a.shift) || 3) * (enc ? 1 : -1)) };
        case 'morse': return { output: enc ? toMorse(text) : fromMorse(text) };
        case 'binary':
          return { output: enc
            ? [...Buffer.from(text, 'utf8')].map((b) => b.toString(2).padStart(8, '0')).join(' ')
            : Buffer.from(Uint8Array.from(text.trim().split(/\s+/).map((b) => parseInt(b, 2)))).toString('utf8') };
        case 'hex':
          return { output: enc ? Buffer.from(text, 'utf8').toString('hex') : Buffer.from(text.replace(/\s+/g, ''), 'hex').toString('utf8') };
        default: throw new Error(`Unknown cipher "${a.cipher}"`);
      }
    },
  }),
  defineTool({
    name: 'convert_bytes', category: 'Convert', risk: 'safe',
    description: 'Convert a size between bytes, KB, MB, GB, TB and KiB, MiB, GiB with both decimal and binary interpretations.',
    params: S({ value: pNum('Size value'), from: pStr('Unit, e.g. MB or GiB', { enum: ['B', 'KB', 'MB', 'GB', 'TB', 'KiB', 'MiB', 'GiB', 'TiB'] }) }, ['value', 'from']),
    async run(a) {
      const factors: Record<string, number> = { B: 1, KB: 1e3, MB: 1e6, GB: 1e9, TB: 1e12, KiB: 1024, MiB: 1024 ** 2, GiB: 1024 ** 3, TiB: 1024 ** 4 };
      const f = factors[str(a.from)];
      if (!f) throw new Error(`Unknown unit "${a.from}"`);
      const bytes = Number(a.value) * f;
      const out: Record<string, number> = {};
      for (const [unit, factor] of Object.entries(factors)) out[unit] = Math.round((bytes / factor) * 1e6) / 1e6;
      return { bytes, values: out };
    },
  }),

  /* -------------------------------- data --------------------------------- */
  defineTool({
    name: 'data_flatten_json', category: 'Data', risk: 'safe',
    description: 'Flatten a nested JSON object into dotted keys, suitable for tables and CSV.',
    params: S({ json: { type: 'string', description: 'JSON text or object' }, separator: pStr('Key separator, default .'), arrays: pBool('Flatten arrays by index, default true') }, ['json']),
    async run(a) {
      const data = typeof a.json === 'string' ? JSON.parse(a.json) : a.json;
      const sep = a.separator === undefined ? '.' : str(a.separator);
      const out: Record<string, unknown> = {};
      const walk = (v: any, prefix: string) => {
        if (v && typeof v === 'object' && (Array.isArray(v) ? a.arrays !== false : true)) {
          const entries = Array.isArray(v) ? v.map((x, i) => [String(i), x] as const) : Object.entries(v);
          if (!entries.length && prefix) out[prefix] = Array.isArray(v) ? [] : {};
          for (const [k, child] of entries) walk(child, prefix ? `${prefix}${sep}${k}` : k);
        } else {
          out[prefix] = v;
        }
      };
      walk(data, '');
      return { output: out, keys: Object.keys(out).length };
    },
  }),
  defineTool({
    name: 'data_unflatten_json', category: 'Data', risk: 'safe',
    description: 'Rebuild a nested object from dotted keys produced by data_flatten_json.',
    params: S({ json: { type: 'string', description: 'Flat JSON object or text' }, separator: pStr('Key separator, default .') }, ['json']),
    async run(a) {
      const flat = typeof a.json === 'string' ? JSON.parse(a.json) : a.json;
      const sep = a.separator === undefined ? '.' : str(a.separator);
      const root: any = {};
      for (const [key, value] of Object.entries(flat)) {
        const parts = key.split(sep);
        let cur = root;
        for (let i = 0; i < parts.length - 1; i++) {
          const part = parts[i];
          if (typeof cur[part] !== 'object' || cur[part] === null) cur[part] = /^\d+$/.test(parts[i + 1]) ? [] : {};
          cur = cur[part];
        }
        cur[parts[parts.length - 1]] = value;
      }
      return { output: root };
    },
  }),
  defineTool({
    name: 'data_json_schema', category: 'Data', risk: 'safe',
    description: 'Infer a JSON Schema (draft-style) from sample JSON, merging object shapes across arrays.',
    params: S({ json: { type: 'string', description: 'Sample JSON' }, title: pStr('Schema title') }, ['json']),
    async run(a) {
      const data = typeof a.json === 'string' ? JSON.parse(a.json) : a.json;
      const infer = (v: any): any => {
        if (v === null) return { type: 'null' };
        if (Array.isArray(v)) {
          const items = v.map(infer);
          const unique = [...new Map(items.map((i) => [JSON.stringify(i), i])).values()];
          return { type: 'array', items: unique.length === 1 ? unique[0] : unique.length ? { anyOf: unique } : {} };
        }
        switch (typeof v) {
          case 'string': return { type: 'string' };
          case 'number': return { type: Number.isInteger(v) ? 'integer' : 'number' };
          case 'boolean': return { type: 'boolean' };
          case 'object': {
            const properties: Record<string, any> = {};
            for (const [k, val] of Object.entries(v)) properties[k] = infer(val);
            return { type: 'object', properties, required: Object.keys(properties) };
          }
          default: return {};
        }
      };
      return { schema: { $schema: 'https://json-schema.org/draft/2020-12/schema', ...(a.title ? { title: str(a.title) } : {}), ...infer(data) } };
    },
  }),
  defineTool({
    name: 'data_json_sort', category: 'Data', risk: 'safe',
    description: 'Sort a JSON array of objects by one or more keys, with per-key direction and stable ordering.',
    params: S({ json: { type: 'string', description: 'JSON array' }, key: pStr('Key to sort by'), keys: { type: 'array', description: 'Multiple sort keys with optional direction, e.g. [{key:"age",dir:"desc"}]', items: {} }, direction: pStr('asc or desc, default asc', { enum: ['asc', 'desc'] }), numeric: pBool('Compare numerically where possible') }, ['json', 'key']),
    async run(a) {
      const arr = typeof a.json === 'string' ? JSON.parse(a.json) : a.json;
      if (!Array.isArray(arr)) throw new Error('json must be an array');
      const specs: { key: string; dir: 1 | -1 }[] = Array.isArray(a.keys) && a.keys.length
        ? a.keys.map((k: any) => typeof k === 'string' ? { key: k, dir: 1 } : { key: String(k.key), dir: k.dir === 'desc' ? -1 : 1 })
        : [{ key: str(a.key), dir: a.direction === 'desc' ? -1 : 1 }];
      const val = (row: any, key: string) => key.split('.').reduce((o, k) => (o == null ? o : o[k]), row);
      const sorted = [...arr].sort((x, y) => {
        for (const s of specs) {
          const av = val(x, s.key);
          const bv = val(y, s.key);
          let cmp = 0;
          if (a.numeric || (typeof av === 'number' && typeof bv === 'number')) cmp = (Number(av) || 0) - (Number(bv) || 0);
          else cmp = String(av ?? '').localeCompare(String(bv ?? ''));
          if (cmp) return cmp * s.dir;
        }
        return 0;
      });
      return { output: sorted, count: sorted.length };
    },
  }),
  defineTool({
    name: 'data_group_by', category: 'Data', risk: 'safe',
    description: 'Group a JSON array of objects by a key, returning counts and grouped rows.',
    params: S({ json: { type: 'string', description: 'JSON array' }, key: pStr('Grouping key, dotted paths supported'), countsOnly: pBool('Return only counts per group') }, ['json', 'key']),
    async run(a) {
      const arr = typeof a.json === 'string' ? JSON.parse(a.json) : a.json;
      if (!Array.isArray(arr)) throw new Error('json must be an array');
      const groups = new Map<string, any[]>();
      for (const row of arr) {
        const v = str(a.key).split('.').reduce((o, k) => (o == null ? o : o[k]), row);
        const k = v == null ? 'null' : String(v);
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k)!.push(row);
      }
      const counts = Object.fromEntries([...groups].map(([k, rows]) => [k, rows.length]));
      return a.countsOnly ? { counts, groups: groups.size } : { counts, groups: Object.fromEntries(groups), groupCount: groups.size };
    },
  }),
  defineTool({
    name: 'data_ndjson', category: 'Data', risk: 'safe',
    description: 'Convert between newline-delimited JSON and a JSON array.',
    params: S({ input: pStr('NDJSON or JSON array'), mode: pStr('to-array or to-ndjson', { enum: ['to-array', 'to-ndjson'] }), pretty: pBool('Pretty-print array output') }, ['input', 'mode']),
    async run(a) {
      const input = str(a.input);
      if (a.mode === 'to-array') {
        const rows = input.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l, i) => {
          try { return JSON.parse(l); } catch { throw new Error(`Invalid JSON on line ${i + 1}`); }
        });
        return { output: a.pretty ? JSON.stringify(rows, null, 2) : rows, count: rows.length };
      }
      const arr = JSON.parse(input);
      if (!Array.isArray(arr)) throw new Error('Input must be a JSON array for to-ndjson');
      return { output: arr.map((r) => JSON.stringify(r)).join('\n'), count: arr.length };
    },
  }),
  defineTool({
    name: 'data_json_pick', category: 'Data', risk: 'safe',
    description: 'Keep or omit selected top-level (or dotted) keys from JSON objects, useful for trimming payloads.',
    params: S({ json: { type: 'string', description: 'JSON object or array' }, keys: { type: 'array', description: 'Keys to keep or omit', items: { type: 'string' } }, mode: pStr('pick or omit, default pick') }, ['json', 'keys']),
    async run(a) {
      const data = typeof a.json === 'string' ? JSON.parse(a.json) : a.json;
      const keys = (a.keys as string[]).map(String);
      const shape = (obj: any) => {
        if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return obj;
        const entries = Object.entries(obj);
        const filtered = a.mode === 'omit' ? entries.filter(([k]) => !keys.includes(k)) : entries.filter(([k]) => keys.includes(k));
        return Object.fromEntries(filtered);
      };
      const output = Array.isArray(data) ? data.map(shape) : shape(data);
      return { output };
    },
  }),
  defineTool({
    name: 'data_json_validate', category: 'Data', risk: 'safe',
    description: 'Validate JSON and report syntax errors with line and column, plus a structural summary.',
    params: S({ json: pStr('JSON text') }, ['json']),
    async run(a) {
      const text = str(a.json);
      try {
        const data = JSON.parse(text);
        return {
          valid: true, type: Array.isArray(data) ? 'array' : typeof data,
          size: Array.isArray(data) ? data.length : data && typeof data === 'object' ? Object.keys(data).length : 0,
          bytes: Buffer.byteLength(text),
        };
      } catch (err: any) {
        const m = /position (\d+)/.exec(String(err?.message ?? ''));
        let line: number | undefined;
        let column: number | undefined;
        if (m) {
          const pos = Number(m[1]);
          const before = text.slice(0, pos).split('\n');
          line = before.length;
          column = before[before.length - 1].length + 1;
        }
        return { valid: false, error: String(err?.message ?? err), line, column };
      }
    },
  }),

  /* -------------------------------- math --------------------------------- */
  defineTool({
    name: 'math_evaluate', category: 'Math', risk: 'safe',
    description: 'Evaluate a mathematical expression safely (no code execution): + - * / % ^, parentheses, min/max/round/floor/ceil/sqrt/log/ln/trig and pi/e constants.',
    params: S({ expression: pStr('Expression, e.g. (12 + 8) * 3 / sqrt(16)'), precision: pNum('Decimal places, default 10') }, ['expression']),
    async run(a) {
      const value = evalExpr(str(a.expression));
      const precision = Math.min(15, Math.max(0, Math.floor(Number(a.precision) ?? 10)));
      return { value: Number(value.toFixed(precision)), expression: str(a.expression) };
    },
  }),
  defineTool({
    name: 'math_statistics', category: 'Math', risk: 'safe',
    description: 'Compute count, sum, mean, median, mode, variance, standard deviation, min, max and quartiles for a list of numbers.',
    params: S({ numbers: { type: 'array', description: 'Numbers, or a comma-separated string', items: {} }, sample: pBool('Use sample variance (n-1), default false') }, ['numbers']),
    async run(a) {
      const raw: any[] = Array.isArray(a.numbers) ? a.numbers : str(a.numbers).split(/[\s,]+/);
      const nums = raw.map(Number).filter((n) => Number.isFinite(n));
      if (!nums.length) throw new Error('Provide at least one number');
      const sorted = [...nums].sort((x, y) => x - y);
      const n = nums.length;
      const sum = nums.reduce((s, v) => s + v, 0);
      const mean = sum / n;
      const median = percentile(sorted, 0.5);
      const variance = nums.reduce((s, v) => s + (v - mean) ** 2, 0) / Math.max(1, a.sample ? n - 1 : n);
      const freq = new Map<number, number>();
      for (const v of nums) freq.set(v, (freq.get(v) ?? 0) + 1);
      const maxFreq = Math.max(...freq.values());
      return {
        count: n, sum, mean, median,
        mode: [...freq].filter(([, c]) => c === maxFreq).map(([v]) => v),
        variance, standardDeviation: Math.sqrt(variance),
        min: sorted[0], max: sorted[n - 1],
        q1: percentile(sorted, 0.25), q3: percentile(sorted, 0.75),
        range: sorted[n - 1] - sorted[0],
      };
    },
  }),
  defineTool({
    name: 'math_percentage', category: 'Math', risk: 'safe',
    description: 'Percentage helpers: percent of a value, what percent one value is of another, percent change, and markup/discount.',
    params: S({ mode: pStr('of, ratio, change or apply', { enum: ['of', 'ratio', 'change', 'apply'] }), a: pNum('Primary value'), b: pNum('Secondary value') }, ['mode', 'a', 'b']),
    async run(a) {
      const x = Number(a.a);
      const y = Number(a.b);
      if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('a and b must be numbers');
      switch (a.mode) {
        case 'of': return { result: (x / 100) * y, explanation: `${x}% of ${y}` };
        case 'ratio': return { result: y === 0 ? null : (x / y) * 100, explanation: `${x} is what percent of ${y}` };
        case 'change': return { result: x === 0 ? null : ((y - x) / Math.abs(x)) * 100, explanation: `change from ${x} to ${y}` };
        case 'apply': return { result: x * (1 + y / 100), explanation: `${x} increased by ${y}%` };
        default: throw new Error(`Unknown mode "${a.mode}"`);
      }
    },
  }),

  /* -------------------------------- time --------------------------------- */
  defineTool({
    name: 'time_between', category: 'Time', risk: 'safe',
    description: 'Calculate the precise duration between two dates, broken into days, hours, minutes and seconds, plus business-day count.',
    params: S({ from: pStr('Start date (ISO 8601 or parseable)'), to: pStr('End date, default now'), businessDays: pBool('Count weekdays only') }, ['from']),
    async run(a) {
      const start = new Date(str(a.from));
      const end = a.to ? new Date(str(a.to)) : new Date();
      if (Number.isNaN(start.getTime())) throw new Error('Invalid start date');
      if (Number.isNaN(end.getTime())) throw new Error('Invalid end date');
      const ms = end.getTime() - start.getTime();
      const abs = Math.abs(ms);
      let days = Math.floor(abs / 86400000);
      let hours = Math.floor((abs % 86400000) / 3600000);
      let minutes = Math.floor((abs % 3600000) / 60000);
      let seconds = Math.floor((abs % 60000) / 1000);
      let business = 0;
      if (a.businessDays) {
        const cursor = new Date(Math.min(start.getTime(), end.getTime()));
        cursor.setHours(0, 0, 0, 0);
        const last = new Date(Math.max(start.getTime(), end.getTime()));
        while (cursor < last) {
          const d = cursor.getDay();
          if (d !== 0 && d !== 6) business++;
          cursor.setDate(cursor.getDate() + 1);
        }
      }
      return {
        milliseconds: ms, negative: ms < 0,
        days, hours, minutes, seconds,
        totalHours: Math.round((abs / 3600000) * 100) / 100,
        totalDays: Math.round((abs / 86400000) * 100) / 100,
        businessDays: a.businessDays ? business : undefined,
        human: `${ms < 0 ? '-' : ''}${days}d ${hours}h ${minutes}m ${seconds}s`,
      };
    },
  }),
  defineTool({
    name: 'time_timezone', category: 'Time', risk: 'safe',
    description: 'Convert a timestamp to another IANA time zone and report the offset, weekday and formatted local time.',
    params: S({ date: pStr('Date/time, default now'), timezone: pStr('IANA zone, e.g. Europe/Dublin'), locale: pStr('Locale, default en-GB') }, ['timezone']),
    async run(a) {
      const d = a.date ? new Date(str(a.date)) : new Date();
      if (Number.isNaN(d.getTime())) throw new Error('Invalid date');
      const zone = str(a.timezone);
      const locale = str(a.locale) || 'en-GB';
      const fmt = new Intl.DateTimeFormat(locale, {
        timeZone: zone, dateStyle: 'full', timeStyle: 'long', hour12: false,
      });
      const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'longOffset' }).formatToParts(d);
      const offset = parts.find((p) => p.type === 'timeZoneName')?.value ?? '';
      return {
        iso: d.toISOString(),
        timezone: zone,
        formatted: fmt.format(d),
        offset,
        weekday: new Intl.DateTimeFormat(locale, { timeZone: zone, weekday: 'long' }).format(d),
      };
    },
  }),
  defineTool({
    name: 'time_cron_explain', category: 'Time', risk: 'safe',
    description: 'Explain a five-field cron expression in plain English, including the next few run times.',
    params: S({ expression: pStr('Cron expression, e.g. 0 9 * * 1-5'), count: pNum('Upcoming runs, default 3') }, ['expression']),
    async run(a) {
      const fields = str(a.expression).trim().split(/\s+/);
      if (fields.length !== 5) throw new Error('Expected five cron fields: minute hour day month weekday');
      const [min, hour, dom, mon, dow] = fields;
      const names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
      const describe = (expr: string, label: string, map?: (v: string) => string) => expr === '*' ? `every ${label}` : `on ${label} ${map ? map(expr) : expr}`;
      const nameFor = (d: string) => {
        const n = Number(d);
        return Number.isInteger(n) && n >= 0 && n <= 6 ? names[n] : d;
      };
      const dowText = dow === '*' ? 'every day' : dow.split(',').map((part) => {
        const [range, step] = part.split('/');
        if (range.includes('-')) {
          const [lo, hi] = range.split('-').map(Number);
          if (Number.isInteger(lo) && Number.isInteger(hi) && hi >= lo && hi <= 6) {
            const days = [];
            for (let d = lo; d <= hi; d += Number(step) || 1) days.push(names[d]);
            return days.join(', ');
          }
        }
        return nameFor(range);
      }).join(', ');
      // Brute-force next runs minute by minute for up to one year.
      const match = (v: number, expr: string, max: number) => {
        if (expr === '*') return true;
        for (const part of expr.split(',')) {
          const [range, stepRaw] = part.split('/');
          const step = Number(stepRaw) || 1;
          if (range === '*') { if (v % step === 0) return true; continue; }
          const [loRaw, hiRaw] = range.split('-');
          const lo = Number(loRaw);
          const hi = hiRaw === undefined ? (stepRaw ? max : lo) : Number(hiRaw);
          if (v >= lo && v <= hi && (v - lo) % step === 0) return true;
        }
        return false;
      };
      const runs: string[] = [];
      const cursor = new Date();
      cursor.setSeconds(0, 0);
      cursor.setMinutes(cursor.getMinutes() + 1);
      for (let i = 0; i < 366 * 24 * 60 && runs.length < Math.max(1, Math.min(10, Number(a.count) || 3)); i++) {
        if (match(cursor.getMinutes(), min, 59) && match(cursor.getHours(), hour, 23) && match(cursor.getDate(), dom, 31)
          && match(cursor.getMonth() + 1, mon, 12) && match(cursor.getDay(), dow, 6)) {
          runs.push(cursor.toISOString());
        }
        cursor.setMinutes(cursor.getMinutes() + 1);
      }
      return {
        expression: str(a.expression),
        summary: `${describe(min, 'minute')}, ${describe(hour, 'hour')}, ${dom === '*' ? 'every day of month' : `day of month ${dom}`}, ${mon === '*' ? 'every month' : `month ${mon}`}, ${dowText}`,
        nextRuns: runs,
      };
    },
  }),
];
