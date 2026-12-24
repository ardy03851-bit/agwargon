import crypto from 'node:crypto';
import { defineTool, runProcess } from './types';

const S = (props: Record<string, any>, required: string[] = []) => ({
  type: 'object' as const, properties: props, required, additionalProperties: false,
});
const pStr = (description: string, extra: Record<string, any> = {}) => ({ type: 'string', description, ...extra });
const pNum = (description: string) => ({ type: 'number', description });
const pBool = (description: string) => ({ type: 'boolean', description });

function parseJson(value: unknown, label = 'input'): any {
  if (typeof value !== 'string') return value;
  try { return JSON.parse(value); } catch (err: any) { throw new Error(`Invalid JSON in ${label}: ${err?.message}`); }
}

function deepGet(obj: any, dotted: string): any {
  let cur = obj;
  for (const key of dotted.split('.').filter(Boolean)) {
    if (cur == null) return undefined;
    cur = Array.isArray(cur) && /^\d+$/.test(key) ? cur[Number(key)] : cur[key];
  }
  return cur;
}

export const dataTools = [
  defineTool({
    name: 'data_json_query', category: 'Data', risk: 'safe', core: true,
    description: 'Extract a value from JSON (string or object) using a dotted path, e.g. "users.0.email".',
    params: S({ json: { type: 'string', description: 'JSON text or object' }, path: pStr('Dotted path'), fallback: pStr('Value to return when the path is missing') }, ['json', 'path']),
    async run(a) {
      const data = parseJson(a.json);
      const value = deepGet(data, String(a.path));
      return value === undefined && a.fallback !== undefined
        ? { value: a.fallback, missing: true }
        : { value: value === undefined ? null : value, type: Array.isArray(value) ? 'array' : typeof value };
    },
  }),
  defineTool({
    name: 'data_json_format', category: 'Data', risk: 'safe',
    description: 'Pretty-print or minify JSON, optionally sorted by key. Validates as it goes.',
    params: S({ json: { type: 'string' }, minify: pBool('Remove all whitespace'), sortKeys: pBool('Sort object keys alphabetically'), indent: pNum('Spaces, default 2') }),
    async run(a) {
      const data = parseJson(a.json);
      const sort = (v: any): any => {
        if (Array.isArray(v)) return v.map(sort);
        if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sort(v[k])]));
        return v;
      };
      const shaped = a.sortKeys ? sort(data) : data;
      const out = a.minify ? JSON.stringify(shaped) : JSON.stringify(shaped, null, Number(a.indent) || 2);
      return { output: out, bytes: Buffer.byteLength(out), valid: true };
    },
  }),
  defineTool({
    name: 'data_json_merge', category: 'Data', risk: 'safe',
    description: 'Deep-merge multiple JSON objects; later objects win for scalar conflicts.',
    params: S({ objects: { type: 'array', description: 'Array of JSON strings or objects', items: {} } }, ['objects']),
    async run(a) {
      const merge = (target: any, src: any): any => {
        if (Array.isArray(src)) return src;
        if (!src || typeof src !== 'object') return src;
        const out = target && typeof target === 'object' && !Array.isArray(target) ? { ...target } : {};
        for (const [k, v] of Object.entries(src)) out[k] = k in out ? merge(out[k], v) : v;
        return out;
      };
      const result = (a.objects as any[]).map((o) => parseJson(o)).reduce((acc, o) => merge(acc, o), {});
      return { merged: result };
    },
  }),
  defineTool({
    name: 'data_text_diff', category: 'Data', risk: 'safe', core: true,
    description: 'Line-by-line diff between two texts, showing added and removed lines.',
    params: S({ before: pStr('Original text'), after: pStr('New text'), context: pNum('Unchanged lines to keep around changes') }, ['before', 'after']),
    async run(a) {
      const A = String(a.before).split('\n');
      const B = String(a.after).split('\n');
      const n = A.length;
      const m = B.length;
      const dp: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
      for (let i = n - 1; i >= 0; i--) {
        for (let j = m - 1; j >= 0; j--) {
          dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
        }
      }
      const ops: { type: 'same' | 'add' | 'del'; text: string }[] = [];
      let i = 0;
      let j = 0;
      while (i < n && j < m) {
        if (A[i] === B[j]) { ops.push({ type: 'same', text: A[i] }); i++; j++; }
        else if (dp[i + 1][j] >= dp[i][j + 1]) { ops.push({ type: 'del', text: A[i] }); i++; }
        else { ops.push({ type: 'add', text: B[j] }); j++; }
      }
      while (i < n) { ops.push({ type: 'del', text: A[i++] }); }
      while (j < m) { ops.push({ type: 'add', text: B[j++] }); }
      const added = ops.filter((o) => o.type === 'add').length;
      const removed = ops.filter((o) => o.type === 'del').length;
      const ctxLines = Number(a.context) || 2;
      let keep = ops.map(() => false);
      ops.forEach((op, idx) => {
        if (op.type !== 'same') {
          for (let k = Math.max(0, idx - ctxLines); k <= Math.min(ops.length - 1, idx + ctxLines); k++) keep[k] = true;
        }
      });
      if (ops.length < 400) keep = keep.map(() => true);
      const diff = ops.filter((_, idx) => keep[idx]).map((o) => `${o.type === 'add' ? '+' : o.type === 'del' ? '-' : ' '} ${o.text}`);
      return { added, removed, unchanged: ops.length - added - removed, diff: diff.slice(0, 600).join('\n') };
    },
  }),
  defineTool({
    name: 'data_text_stats', category: 'Data', risk: 'safe',
    description: 'Count characters, words, lines, sentences and read time for a text.',
    params: S({ text: pStr('Text to analyse') }, ['text']),
    async run(a) {
      const text = String(a.text);
      const words = text.trim() ? text.trim().split(/\s+/).length : 0;
      return {
        characters: text.length,
        charactersNoSpaces: text.replace(/\s/g, '').length,
        words,
        lines: text.split('\n').length,
        sentences: (text.match(/[^.!?]+[.!?]+/g) || []).length,
        paragraphs: text.split(/\n\s*\n/).filter((p) => p.trim()).length,
        readMinutes: +(words / 220).toFixed(1),
      };
    },
  }),
  defineTool({
    name: 'data_regex_extract', category: 'Data', risk: 'safe', core: true,
    description: 'Extract all regex matches from text, with capture groups and optional flags.',
    params: S({ text: pStr('Text to search'), pattern: pStr('JavaScript regular expression'), flags: pStr('Flags, default g'), limit: pNum('Max matches, default 200') }, ['text', 'pattern']),
    async run(a) {
      const flags = String(a.flags || 'g').includes('g') ? String(a.flags || 'g') : `${a.flags || ''}g`;
      let re: RegExp;
      try { re = new RegExp(String(a.pattern), flags); } catch (err: any) { throw new Error(`Invalid regex: ${err?.message}`); }
      const out: any[] = [];
      let m: RegExpExecArray | null;
      const limit = Number(a.limit) || 200;
      while ((m = re.exec(String(a.text))) && out.length < limit) {
        out.push({ match: m[0], groups: m.slice(1), index: m.index });
        if (m[0] === '') re.lastIndex++;
      }
      return { count: out.length, matches: out };
    },
  }),
  defineTool({
    name: 'data_regex_replace', category: 'Data', risk: 'safe',
    description: 'Replace text using a regular expression and replacement pattern.',
    params: S({ text: pStr('Input text'), pattern: pStr('Regex'), replacement: pStr('Replacement (supports $1)'), flags: pStr('Flags, default g') }, ['text', 'pattern', 'replacement']),
    async run(a) {
      const re = new RegExp(String(a.pattern), String(a.flags || 'g'));
      const output = String(a.text).replace(re, String(a.replacement));
      return { output, changed: output !== String(a.text), length: output.length };
    },
  }),
  defineTool({
    name: 'data_base64', category: 'Data', risk: 'safe',
    description: 'Encode or decode base64 text.',
    params: S({ action: pStr('encode | decode'), text: pStr('Input') }, ['action', 'text']),
    async run(a) {
      if (a.action === 'decode') {
        const text = Buffer.from(String(a.text), 'base64').toString('utf8');
        return { text, bytes: Buffer.byteLength(text) };
      }
      const encoded = Buffer.from(String(a.text), 'utf8').toString('base64');
      return { base64: encoded, bytes: Buffer.byteLength(String(a.text)) };
    },
  }),
  defineTool({
    name: 'data_url_codec', category: 'Data', risk: 'safe',
    description: 'URL-encode or decode a string, or parse a URL into its parts.',
    params: S({ action: pStr('encode | decode | parse'), text: pStr('Input string or URL') }, ['action', 'text']),
    async run(a) {
      if (a.action === 'encode') return { output: encodeURIComponent(String(a.text)) };
      if (a.action === 'decode') return { output: decodeURIComponent(String(a.text)) };
      const u = new URL(String(a.text));
      return {
        protocol: u.protocol, host: u.host, hostname: u.hostname, port: u.port || undefined,
        pathname: u.pathname, search: u.search, params: Object.fromEntries(u.searchParams.entries()),
        hash: u.hash, origin: u.origin,
      };
    },
  }),
  defineTool({
    name: 'data_hash', category: 'Data', risk: 'safe', core: true,
    description: 'Hash text or a file with md5, sha1, sha256 or sha512.',
    params: S({ text: pStr('Text to hash'), path: pStr('File to hash instead of text'), algorithm: pStr('md5 | sha1 | sha256 | sha512') }, []),
    async run(a, ctx) {
      const algo = String(a.algorithm || 'sha256');
      if (!['md5', 'sha1', 'sha256', 'sha512'].includes(algo)) throw new Error('Unsupported algorithm');
      if (a.path) {
        const { createReadStream } = await import('node:fs');
        const { pipeline } = await import('node:stream/promises');
        const hash = crypto.createHash(algo);
        await pipeline(createReadStream(ctx.resolvePath(a.path)), hash);
        return { algorithm: algo, path: ctx.resolvePath(a.path), digest: hash.digest('hex') };
      }
      if (a.text === undefined) throw new Error('Provide text or path');
      return { algorithm: algo, digest: crypto.createHash(algo).update(String(a.text)).digest('hex') };
    },
  }),
  defineTool({
    name: 'data_uuid', category: 'Data', risk: 'safe',
    description: 'Generate random UUIDs, optionally in bulk.',
    params: S({ count: pNum('How many, default 1, max 100') }),
    async run(a) {
      const count = Math.min(Math.max(Number(a.count) || 1, 1), 100);
      const ids = Array.from({ length: count }, () => crypto.randomUUID());
      return count === 1 ? { uuid: ids[0] } : { uuids: ids };
    },
  }),
  defineTool({
    name: 'data_random', category: 'Data', risk: 'safe',
    description: 'Generate a random string, integer range or secure password.',
    params: S({ kind: pStr('string | int | password'), length: pNum('Length, default 16'), min: pNum('Minimum for int'), max: pNum('Maximum for int') }),
    async run(a) {
      const kind = String(a.kind || 'string');
      if (kind === 'int') {
        const min = Number(a.min ?? 0);
        const max = Number(a.max ?? 100);
        return { value: crypto.randomInt(Math.min(min, max), Math.max(min, max) + 1) };
      }
      const length = Math.min(Math.max(Number(a.length) || 16, 1), 256);
      const alphabet = kind === 'password'
        ? 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789!@#$%^&*-_=+'
        : 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
      let out = '';
      for (let i = 0; i < length; i++) out += alphabet[crypto.randomInt(0, alphabet.length)];
      return { value: out, kind, length };
    },
  }),
  defineTool({
    name: 'data_slugify', category: 'Data', risk: 'safe',
    description: 'Convert text to a URL-safe slug or a file-safe name.',
    params: S({ text: pStr('Input text'), separator: pStr('Separator, default -') }, ['text']),
    async run(a) {
      const sep = String(a.separator || '-');
      const slug = String(a.text).normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
        .toLowerCase().replace(/[^a-z0-9]+/g, sep).replace(new RegExp(`^${sep}+|${sep}+$`, 'g'), '');
      return { slug, length: slug.length };
    },
  }),
  defineTool({
    name: 'data_datetime', category: 'Data', risk: 'safe', core: true,
    description: 'Current time, or convert and format a date. Returns ISO, local, epoch and a formatted string.',
    params: S({ input: pStr('Date string or epoch ms (default now)'), format: pStr('Intl style: short | medium | long | iso'), timezone: pStr('IANA timezone, e.g. Europe/Dublin'), addDays: pNum('Shift by days') }, []),
    async run(a) {
      let date = a.input ? new Date(/^\d+$/.test(String(a.input)) ? Number(a.input) : String(a.input)) : new Date();
      if (Number.isNaN(date.getTime())) throw new Error('Invalid date input');
      if (a.addDays) date = new Date(date.getTime() + Number(a.addDays) * 86400000);
      const tz = a.timezone ? String(a.timezone) : undefined;
      const style = String(a.format || 'medium');
      const formatted = style === 'iso' ? date.toISOString() : date.toLocaleString('en-GB', { dateStyle: style as any, timeStyle: 'short', timeZone: tz });
      return {
        iso: date.toISOString(), epochMs: date.getTime(), epochSeconds: Math.floor(date.getTime() / 1000),
        local: date.toString(), formatted, timezone: tz || Intl.DateTimeFormat().resolvedOptions().timeZone,
        weekday: date.toLocaleDateString('en-GB', { weekday: 'long', timeZone: tz }),
      };
    },
  }),
  defineTool({
    name: 'data_markdown_table', category: 'Data', risk: 'safe',
    description: 'Turn JSON rows (array of objects) into a Markdown table.',
    params: S({ rows: { type: 'array', items: {} }, headers: { type: 'array', items: { type: 'string' } } }, ['rows']),
    async run(a) {
      const rows = (a.rows as any[]).map((r) => (typeof r === 'string' ? parseJson(r) : r));
      if (!rows.length) return { table: '', rows: 0 };
      const headers = (a.headers as string[]) || [...new Set(rows.flatMap((r) => Object.keys(r)))];
      const esc = (v: any) => String(v ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
      const lines = [
        `| ${headers.join(' | ')} |`,
        `| ${headers.map(() => '---').join(' | ')} |`,
        ...rows.map((r) => `| ${headers.map((h) => esc(r[h])).join(' | ')} |`),
      ];
      return { table: lines.join('\n'), rows: rows.length, columns: headers.length };
    },
  }),
  defineTool({
    name: 'data_jwt_decode', category: 'Data', risk: 'safe',
    description: 'Decode a JWT payload and header without verifying the signature (for inspection only).',
    params: S({ token: pStr('JWT string') }, ['token']),
    async run(a) {
      const parts = String(a.token).trim().split('.');
      if (parts.length < 2) throw new Error('Not a JWT');
      const dec = (s: string) => JSON.parse(Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
      const header = dec(parts[0]);
      const payload = dec(parts[1]);
      return {
        header, payload,
        expiresAt: payload.exp ? new Date(payload.exp * 1000).toISOString() : undefined,
        expired: payload.exp ? payload.exp * 1000 < Date.now() : undefined,
        signaturePresent: Boolean(parts[2]),
      };
    },
  }),
  defineTool({
    name: 'data_color_convert', category: 'Data', risk: 'safe',
    description: 'Convert a colour between hex, RGB and HSL, and compute relative luminance/contrast.',
    params: S({ color: pStr('Hex (#52b37d), rgb(...) or hsl(...)') }, ['color']),
    async run(a) {
      const raw = String(a.color).trim();
      let r = 0; let g = 0; let b = 0;
      let m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(raw);
      if (m) {
        const hex = m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1];
        const n = parseInt(hex, 16);
        r = (n >> 16) & 255; g = (n >> 8) & 255; b = n & 255;
      } else if ((m = /rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i.exec(raw))) {
        r = Number(m[1]); g = Number(m[2]); b = Number(m[3]);
      } else if ((m = /hsla?\(\s*([\d.]+)[,\s]+([\d.]+)%[,\s]+([\d.]+)%/i.exec(raw))) {
        const h = Number(m[1]) / 360; const s = Number(m[2]) / 100; const l = Number(m[3]) / 100;
        const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
        const p = 2 * l - q;
        const hue = (t: number) => {
          let tt = t;
          if (tt < 0) tt += 1;
          if (tt > 1) tt -= 1;
          if (tt < 1 / 6) return p + (q - p) * 6 * tt;
          if (tt < 1 / 2) return q;
          if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
          return p;
        };
        r = Math.round(hue(h + 1 / 3) * 255); g = Math.round(hue(h) * 255); b = Math.round(hue(h - 1 / 3) * 255);
      } else throw new Error('Unrecognised colour format');
      const rn = r / 255; const gn = g / 255; const bn = b / 255;
      const max = Math.max(rn, gn, bn); const min = Math.min(rn, gn, bn);
      const l = (max + min) / 2;
      const d = max - min;
      const s = d === 0 ? 0 : l > 0.5 ? d / (2 - max - min) : d / (max + min);
      let h = 0;
      if (d !== 0) {
        if (max === rn) h = ((gn - bn) / d) % 6;
        else if (max === gn) h = (bn - rn) / d + 2;
        else h = (rn - gn) / d + 4;
        h *= 60;
        if (h < 0) h += 360;
      }
      const lum = 0.2126 * rn ** 2.2 + 0.7152 * gn ** 2.2 + 0.0722 * bn ** 2.2;
      const hex = `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
      return {
        hex: hex.toUpperCase(),
        rgb: `rgb(${r}, ${g}, ${b})`, rgba: { r, g, b, a: 1 },
        hsl: `hsl(${Math.round(h)}, ${Math.round(s * 100)}%, ${Math.round(l * 100)}%)`,
        luminance: +lum.toFixed(4),
        contrastOnWhite: +((1.05) / (lum + 0.05)).toFixed(2),
        contrastOnBlack: +((lum + 0.05) / 0.05).toFixed(2),
        suggestedTextColor: lum > 0.35 ? '#0b0c0f' : '#f7f9fe',
      };
    },
  }),
  defineTool({
    name: 'data_template', category: 'Data', risk: 'safe',
    description: 'Fill a template with {{placeholders}} from a JSON object of values.',
    params: S({ template: pStr('Text with {{name}} placeholders'), values: { type: 'object', description: 'Values keyed by placeholder name' }, strict: pBool('Fail when a placeholder has no value') }, ['template', 'values']),
    async run(a) {
      const values = a.values || {};
      const missing: string[] = [];
      const output = String(a.template).replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, key) => {
        const v = deepGet(values, key);
        if (v === undefined) {
          missing.push(key);
          if (a.strict) throw new Error(`Missing value for placeholder: ${key}`);
          return '';
        }
        return typeof v === 'object' ? JSON.stringify(v) : String(v);
      });
      return { output, replaced: missing.length ? undefined : Object.keys(values).length, missing };
    },
  }),
  defineTool({
    name: 'data_unit_convert', category: 'Data', risk: 'safe',
    description: 'Convert between common units of length, mass, data size and temperature.',
    params: S({ value: pNum('Numeric value'), from: pStr('Source unit'), to: pStr('Target unit') }, ['value', 'from', 'to']),
    async run(a) {
      const table: Record<string, number> = {
        m: 1, km: 1000, cm: 0.01, mm: 0.001, mi: 1609.344, ft: 0.3048, in: 0.0254, yd: 0.9144,
        kg: 1, g: 0.001, mg: 0.000001, lb: 0.45359237, oz: 0.028349523,
        b: 1, kb: 1000, kib: 1024, mb: 1e6, mib: 1048576, gb: 1e9, gib: 1073741824, tb: 1e12,
      };
      const from = String(a.from).toLowerCase();
      const to = String(a.to).toLowerCase();
      const value = Number(a.value);
      const temps = ['c', 'f', 'k'];
      if (temps.includes(from) && temps.includes(to)) {
        const c = from === 'c' ? value : from === 'f' ? (value - 32) / 1.8 : value - 273.15;
        const out = to === 'c' ? c : to === 'f' ? c * 1.8 + 32 : c + 273.15;
        return { value, from, to, result: +out.toFixed(4), kind: 'temperature' };
      }
      if (!(from in table) || !(to in table)) throw new Error(`Unsupported units. Supported: ${Object.keys(table).join(', ')}, c, f, k`);
      return { value, from, to, result: +((value * table[from]) / table[to]).toFixed(6), kind: 'ratio' };
    },
  }),
  defineTool({
    name: 'data_run_jq', category: 'Data', risk: 'safe',
    description: 'Transform JSON with a jq expression when jq is installed; otherwise explains and falls back.',
    params: S({ json: { type: 'string' }, expression: pStr('jq filter, e.g. .users | map(.name)') }, ['json', 'expression']),
    async run(a) {
      parseJson(a.json);
      const res = await runProcess('jq', [String(a.expression)], { input: String(a.json), timeoutMs: 15000 });
      if (res.code !== 0) throw new Error(`jq failed (is jq installed?): ${res.stderr.slice(0, 400)}`);
      let parsed: any = res.stdout;
      try { parsed = JSON.parse(res.stdout); } catch { /* keep text */ }
      return { result: parsed };
    },
  }),
];
