import fsp from 'node:fs/promises';
import path from 'node:path';
import { defineTool, ensureDir, humanBytes, resolvePath } from './types';

const S = (props: Record<string, any>, required: string[] = []) => ({
  type: 'object' as const, properties: props, required, additionalProperties: false,
});
const pStr = (description: string, extra: Record<string, any> = {}) => ({ type: 'string', description, ...extra });
const pNum = (description: string) => ({ type: 'number', description });
const pBool = (description: string) => ({ type: 'boolean', description });

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0 Safari/537.36 AGwargon/1.0';

async function timedFetch(url: string, init: RequestInit = {}, timeoutMs = 45000): Promise<Response> {
  if (!/^https?:\/\//i.test(url)) throw new Error(`Only http(s) URLs are supported: ${url}`);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      signal: ctrl.signal,
      redirect: 'follow',
      headers: { 'user-agent': UA, ...(init.headers as Record<string, string> | undefined) },
    });
  } catch (err: any) {
    if (err?.name === 'AbortError') throw new Error(`Request timed out after ${timeoutMs}ms: ${url}`);
    throw new Error(`Request failed: ${err?.message || err}`);
  } finally {
    clearTimeout(timer);
  }
}

function htmlToText(html: string): { text: string; title?: string } {
  const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.trim();
  let body = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(h[1-6])[^>]*>/gi, (_, h) => `\n\n${'#'.repeat(Number(h[1]))} `)
    .replace(/<\/(h[1-6]|p|div|section|article|li|tr|blockquote|pre)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '- ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&mdash;/g, '—').replace(/&ndash;/g, '–')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return { text: body, title };
}

function extractLinks(html: string, base: string): { href: string; text: string }[] {
  const out: { href: string; text: string }[] = [];
  const re = /<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) && out.length < 400) {
    const href = m[1];
    const text = m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160);
    try { out.push({ href: new URL(href, base).toString(), text }); } catch { /* ignore */ }
  }
  return out;
}

export const webTools = [
  defineTool({
    name: 'web_fetch', category: 'Web', risk: 'safe', core: true,
    description: 'Fetch a web page and return its readable text content (scripts and styles removed), plus title and status.',
    params: S({ url: pStr('Absolute http(s) URL'), maxChars: pNum('Character cap, default 20000'), raw: pBool('Return raw HTML body instead of text') }, ['url']),
    async run(a, ctx) {
      if (!ctx.allowNetwork) throw new Error('Network access is disabled in settings');
      const res = await timedFetch(String(a.url), { headers: { accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8' } });
      const raw = await res.text();
      const cap = Number(a.maxChars) || 20000;
      if (a.raw) return { url: res.url, status: res.status, contentType: res.headers.get('content-type'), html: raw.slice(0, cap * 2) };
      const ctype = res.headers.get('content-type') || '';
      let text = raw;
      let title: string | undefined;
      if (ctype.includes('html')) {
        const parsed = htmlToText(raw);
        text = parsed.text;
        title = parsed.title;
      } else if (ctype.includes('json')) {
        try { text = JSON.stringify(JSON.parse(raw), null, 2); } catch { /* keep raw */ }
      }
      return { url: res.url, status: res.status, title, contentType: ctype, characters: text.length, text: text.slice(0, cap) };
    },
  }),
  defineTool({
    name: 'web_http_request', category: 'Web', risk: 'write', core: true,
    description: 'Make an arbitrary HTTP request (any method, headers, body) and return status, headers and body. Use for REST APIs.',
    params: S({
      url: pStr('Absolute URL'),
      method: pStr('GET | POST | PUT | PATCH | DELETE | HEAD. Default GET'),
      headers: { type: 'object', description: 'Optional headers object' },
      body: pStr('Request body (string)'),
      json: { type: 'object', description: 'JSON body (sets content-type)' },
      maxChars: pNum('Body cap, default 20000'),
    }, ['url']),
    async run(a, ctx) {
      if (!ctx.allowNetwork) throw new Error('Network access is disabled in settings');
      const headers: Record<string, string> = { ...(a.headers || {}) };
      let body: string | undefined;
      if (a.json && typeof a.json === 'object') {
        body = JSON.stringify(a.json);
        headers['content-type'] = headers['content-type'] || 'application/json';
      } else if (typeof a.body === 'string') body = a.body;
      const method = (a.method || (body ? 'POST' : 'GET')).toUpperCase();
      const res = await timedFetch(String(a.url), { method, headers, body });
      const text = await res.text();
      const cap = Number(a.maxChars) || 20000;
      let pretty = text;
      try { pretty = JSON.stringify(JSON.parse(text), null, 2); } catch { /* keep */ }
      return {
        status: res.status,
        ok: res.ok,
        headers: Object.fromEntries(res.headers.entries()),
        bytes: Buffer.byteLength(text),
        body: pretty.slice(0, cap),
      };
    },
  }),
  defineTool({
    name: 'web_download', category: 'Web', risk: 'write', core: true,
    description: 'Download a file from a URL to disk. Returns the saved path and size.',
    params: S({ url: pStr('File URL'), destination: pStr('Target file path or folder'), overwrite: pBool('Overwrite existing file') }, ['url', 'destination']),
    async run(a, ctx) {
      if (!ctx.allowNetwork) throw new Error('Network access is disabled in settings');
      const res = await timedFetch(String(a.url), {});
      if (!res.ok) throw new Error(`Download failed with HTTP ${res.status}`);
      let dest = ctx.resolvePath(a.destination);
      const stat = await fsp.stat(dest).catch(() => null);
      if (stat?.isDirectory()) {
        const name = path.basename(new URL(res.url).pathname) || 'download.bin';
        dest = path.join(dest, name);
      }
      if (!a.overwrite && await fsp.access(dest).then(() => true).catch(() => false)) {
        throw new Error(`File already exists: ${dest}. Pass overwrite:true to replace it.`);
      }
      await ensureDir(path.dirname(dest));
      const buf = Buffer.from(await res.arrayBuffer());
      await fsp.writeFile(dest, buf);
      return { path: dest, bytes: buf.length, human: humanBytes(buf.length), contentType: res.headers.get('content-type') };
    },
  }),
  defineTool({
    name: 'web_extract_links', category: 'Web', risk: 'safe',
    description: 'List all links on a page with resolved absolute URLs and link text.',
    params: S({ url: pStr('Page URL'), filter: pStr('Only include links containing this substring') }, ['url']),
    async run(a, ctx) {
      if (!ctx.allowNetwork) throw new Error('Network access is disabled in settings');
      const res = await timedFetch(String(a.url));
      const html = await res.text();
      let links = extractLinks(html, res.url);
      if (a.filter) links = links.filter((l) => l.href.includes(a.filter) || l.text.includes(a.filter));
      return { url: res.url, count: links.length, links: links.slice(0, 300) };
    },
  }),
  defineTool({
    name: 'web_rss', category: 'Web', risk: 'safe',
    description: 'Parse an RSS or Atom feed into items (title, link, published, summary).',
    params: S({ url: pStr('Feed URL'), limit: pNum('Max items, default 20') }, ['url']),
    async run(a, ctx) {
      if (!ctx.allowNetwork) throw new Error('Network access is disabled in settings');
      const res = await timedFetch(String(a.url));
      const xml = await res.text();
      const limit = Number(a.limit) || 20;
      const blocks = xml.split(/<item[\s>]|<entry[\s>]/i).slice(1, limit + 1);
      const pick = (block: string, tag: string) => {
        const m = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i'));
        if (!m) return undefined;
        return m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, '').trim();
      };
      const items = blocks.map((b) => ({
        title: pick(b, 'title'),
        link: pick(b, 'link') || b.match(/<link[^>]*href=["']([^"']+)/i)?.[1],
        published: pick(b, 'pubDate') || pick(b, 'published') || pick(b, 'updated'),
        summary: (pick(b, 'description') || pick(b, 'summary') || pick(b, 'content') || '').slice(0, 600),
      }));
      return { url: res.url, count: items.length, items };
    },
  }),
  defineTool({
    name: 'web_check_status', category: 'Web', risk: 'safe',
    description: 'Check whether a URL is reachable: HTTP status, redirect chain destination and response time.',
    params: S({ url: pStr('URL to check') }, ['url']),
    async run(a, ctx) {
      if (!ctx.allowNetwork) throw new Error('Network access is disabled in settings');
      const started = Date.now();
      try {
        const res = await timedFetch(String(a.url), { method: 'GET' }, 20000);
        await res.arrayBuffer().catch(() => null);
        return { url: String(a.url), finalUrl: res.url, status: res.status, ok: res.ok, ms: Date.now() - started };
      } catch (err: any) {
        return { url: String(a.url), ok: false, error: String(err?.message || err), ms: Date.now() - started };
      }
    },
  }),
  defineTool({
    name: 'web_json_query', category: 'Web', risk: 'safe',
    description: 'Fetch a JSON endpoint and extract a value with a dotted path (e.g. "data.items.0.name").',
    params: S({ url: pStr('JSON endpoint'), path: pStr('Dotted path into the response, e.g. results.0.title'), headers: { type: 'object' } }, ['url']),
    async run(a, ctx) {
      if (!ctx.allowNetwork) throw new Error('Network access is disabled in settings');
      const res = await timedFetch(String(a.url), { headers: { accept: 'application/json', ...(a.headers || {}) } });
      const text = await res.text();
      let data: any;
      try { data = JSON.parse(text); } catch { throw new Error(`Response is not JSON (HTTP ${res.status}): ${text.slice(0, 300)}`); }
      if (!a.path) return { status: res.status, data };
      let cur = data;
      for (const key of String(a.path).split('.')) {
        if (cur == null) return { status: res.status, value: null, path: a.path };
        cur = Array.isArray(cur) && /^\d+$/.test(key) ? cur[Number(key)] : cur[key];
      }
      return { status: res.status, path: a.path, value: cur };
    },
  }),
  defineTool({
    name: 'web_read_sitemap', category: 'Web', risk: 'safe',
    description: 'Read a sitemap.xml and list up to 300 URLs.',
    params: S({ url: pStr('Sitemap URL, or a site URL to resolve /sitemap.xml') }, ['url']),
    async run(a, ctx) {
      if (!ctx.allowNetwork) throw new Error('Network access is disabled in settings');
      let target = String(a.url);
      if (!/sitemap|\.xml/i.test(target)) target = new URL('/sitemap.xml', target).toString();
      const res = await timedFetch(target);
      const xml = await res.text();
      const urls = [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((m) => m[1]).slice(0, 300);
      return { sitemap: target, status: res.status, count: urls.length, urls };
    },
  }),
  defineTool({
    name: 'web_post_form', category: 'Web', risk: 'write',
    description: 'Submit an application/x-www-form-urlencoded form and return the response text.',
    params: S({ url: pStr('Form action URL'), fields: { type: 'object', description: 'Field name → value' }, method: pStr('POST or PUT') }, ['url', 'fields']),
    async run(a, ctx) {
      if (!ctx.allowNetwork) throw new Error('Network access is disabled in settings');
      const params = new URLSearchParams();
      for (const [k, v] of Object.entries(a.fields || {})) params.append(k, String(v));
      const res = await timedFetch(String(a.url), {
        method: (a.method || 'POST').toUpperCase(),
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: params.toString(),
      });
      const text = await res.text();
      return { status: res.status, ok: res.ok, body: htmlToText(text).text.slice(0, 8000) };
    },
  }),
  defineTool({
    name: 'web_robots', category: 'Web', risk: 'safe',
    description: 'Fetch and summarise a site robots.txt (allowed/blocked rules and sitemaps).',
    params: S({ url: pStr('Site URL or robots.txt URL') }, ['url']),
    async run(a, ctx) {
      if (!ctx.allowNetwork) throw new Error('Network access is disabled in settings');
      let target = String(a.url);
      if (!target.includes('robots.txt')) target = new URL('/robots.txt', target).toString();
      const res = await timedFetch(target);
      const text = await res.text();
      const sitemaps = [...text.matchAll(/sitemap:\s*(\S+)/gi)].map((m) => m[1]);
      const disallow = text.split('\n').filter((l) => /^disallow:/i.test(l.trim())).map((l) => l.trim());
      return { status: res.status, sitemaps, disallowCount: disallow.length, disallow: disallow.slice(0, 80), raw: text.slice(0, 4000) };
    },
  }),
  defineTool({
    name: 'web_search_page_text', category: 'Web', risk: 'safe',
    description: 'Fetch several pages in parallel and return their readable text, for quick multi-source reading.',
    params: S({ urls: { type: 'array', items: { type: 'string' }, description: 'Up to 6 URLs' }, maxCharsPerPage: pNum('Cap per page, default 6000') }, ['urls']),
    async run(a, ctx) {
      if (!ctx.allowNetwork) throw new Error('Network access is disabled in settings');
      const urls = (a.urls as string[]).slice(0, 6);
      const cap = Number(a.maxCharsPerPage) || 6000;
      const results = await Promise.all(urls.map(async (url) => {
        try {
          const res = await timedFetch(url, {}, 30000);
          const raw = await res.text();
          const parsed = (res.headers.get('content-type') || '').includes('html') ? htmlToText(raw) : { text: raw, title: undefined };
          return { url: res.url, status: res.status, title: parsed.title, text: parsed.text.slice(0, cap) };
        } catch (err: any) {
          return { url, error: String(err?.message || err) };
        }
      }));
      return { pages: results };
    },
  }),
];

/** Resolve a path against the app data dir rather than the workspace (for caches). */
export function dataPath(base: string, p: string): string {
  return path.isAbsolute(p) ? p : path.join(base, p);
}
