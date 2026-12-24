import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

/**
 * Provider / model logo resolution.
 *
 * Every provider gets a real mark where one exists, resolved through a chain of
 * sources and cached on disk as a data URI so it keeps working offline:
 *   1. brand SVG from the Simple Icons CDN
 *   2. site favicon (Google favicon service)
 *   3. Clearbit company logo
 *   4. a generated graphite monogram with a deterministic accent
 *
 * The renderer can also fall back to its own monogram if this returns nothing.
 */

const cacheDir = () => path.join(app.getPath('userData'), 'data', 'logos');

const BUILTIN_SLUGS: Record<string, string> = {
  openai: 'openai', anthropic: 'anthropic', claude: 'anthropic', google: 'google',
  gemini: 'googlegemini', deepseek: 'deepseek', mistral: 'mistralai', groq: 'groq',
  xai: 'x', openrouter: 'openrouter', together: 'together', fireworks: 'fireworks',
  perplexity: 'perplexity', cohere: 'cohere', cerebras: 'cerebras', hyperbolic: 'hyperbolic',
  novita: 'novita', deepinfra: 'deepinfra', litellm: 'litellm', ollama: 'ollama',
  lmstudio: 'lmstudio', vllm: 'vllm', meta: 'meta', llama: 'meta', qwen: 'alibabacloud',
  github: 'github', gitlab: 'gitlab', notion: 'notion', slack: 'slack', postgres: 'postgresql',
  sqlite: 'sqlite', brave: 'brave', tavily: 'tavily', exa: 'exa', duckduckgo: 'duckduckgo',
  searxng: 'searxng', redai: 'reddit', puppeteer: 'puppeteer', playwright: 'playwright',
};

const DOMAIN_HINTS: Record<string, string> = {
  openai: 'openai.com', anthropic: 'anthropic.com', google: 'gemini.google.com',
  deepseek: 'deepseek.com', mistral: 'mistral.ai', groq: 'groq.com', xai: 'x.ai',
  openrouter: 'openrouter.ai', together: 'together.ai', fireworks: 'fireworks.ai',
  perplexity: 'perplexity.ai', cohere: 'cohere.com', cerebras: 'cerebras.ai',
  hyperbolic: 'hyperbolic.xyz', novita: 'novita.ai', deepinfra: 'deepinfra.com',
  litellm: 'litellm.ai', ollama: 'ollama.com', lmstudio: 'lmstudio.ai', vllm: 'vllm.ai',
  redai: 'redai.pl', brave: 'brave.com', tavily: 'tavily.com', exa: 'exa.ai',
  duckduckgo: 'duckduckgo.com', searxng: 'searxng.org', notion: 'notion.so',
  slack: 'slack.com', github: 'github.com', postgres: 'postgresql.org', sqlite: 'sqlite.org',
};

function slugFor(name: string, hint?: string): string {
  const key = (hint || name).toLowerCase().replace(/[^a-z0-9]/g, '');
  if (BUILTIN_SLUGS[key]) return BUILTIN_SLUGS[key];
  const direct = name.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (BUILTIN_SLUGS[direct]) return BUILTIN_SLUGS[direct];
  // Trim common suffixes so "Mistral AI" -> "mistral"
  const trimmed = direct.replace(/(ai|inc|labs|api|proxy|server|cloud|search)$/, '');
  return BUILTIN_SLUGS[trimmed] || trimmed || direct;
}

function domainFor(name: string, hint?: string): string | null {
  if (hint && hint.includes('.')) return hint.replace(/^domain:/, '');
  const key = name.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (DOMAIN_HINTS[key]) return DOMAIN_HINTS[key];
  const trimmed = key.replace(/(ai|inc|labs|api|proxy|server|cloud|search)$/, '');
  if (DOMAIN_HINTS[trimmed]) return DOMAIN_HINTS[trimmed];
  return null;
}

async function grab(url: string, timeoutMs = 7000): Promise<{ data: Buffer; type: string } | null> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AGwargon/1.0' },
    });
    if (!res.ok) return null;
    const type = res.headers.get('content-type') || 'image/png';
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 64 || buf.length > 900_000) return null;
    return { data: buf, type };
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

function monogramSvg(name: string): string {
  const letters = name.replace(/[^A-Za-z0-9 ]/g, ' ').trim().split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || 'A';
  const hues = [154, 205, 34, 12, 268, 190];
  const hash = [...name].reduce((a, c) => a + c.charCodeAt(0), 0);
  const hue = hues[hash % hues.length];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue} 18% 30%)"/><stop offset="1" stop-color="hsl(${hue} 14% 14%)"/></linearGradient></defs><rect width="64" height="64" rx="16" fill="url(#g)"/><rect x="0.5" y="0.5" width="63" height="63" rx="15.5" fill="none" stroke="rgba(255,255,255,0.14)"/><text x="32" y="41" font-family="ui-monospace,Menlo,Consolas,monospace" font-size="24" font-weight="600" fill="hsl(${hue} 40% 82%)" text-anchor="middle">${letters}</text></svg>`;
}

function dataUri(data: Buffer, type: string): string {
  return `data:${type.split(';')[0]};base64,${data.toString('base64')}`;
}

export const logos = {
  monogram(name: string): string {
    return dataUri(Buffer.from(monogramSvg(name)), 'image/svg+xml');
  },

  async resolve(name: string, hint?: string, force = false): Promise<string> {
    const slug = slugFor(name, hint);
    const domain = domainFor(name, hint);
    const keyRaw = `${slug}|${domain || ''}|v2`;
    const hash = crypto.createHash('sha1').update(keyRaw).digest('hex');
    const dir = cacheDir();
    const file = path.join(dir, `${hash}.txt`);
    if (!force) {
      try {
        const cached = fs.readFileSync(file, 'utf8');
        if (cached && cached.startsWith('data:')) return cached;
      } catch { /* miss */ }
    }

    const candidates: string[] = [];
    if (slug) candidates.push(`https://cdn.simpleicons.org/${encodeURIComponent(slug)}`);
    if (domain) {
      candidates.push(`https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=128`);
      candidates.push(`https://logo.clearbit.com/${domain}`);
    }

    for (const url of candidates) {
      const got = await grab(url);
      if (!got) continue;
      if (got.type.includes('svg') || got.data.subarray(0, 64).toString('utf8').includes('<svg')) {
        const uri = dataUri(got.data, 'image/svg+xml');
        try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, uri); } catch { /* ignore */ }
        return uri;
      }
      if (got.type.includes('image')) {
        const uri = dataUri(got.data, got.type);
        try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, uri); } catch { /* ignore */ }
        return uri;
      }
    }
    const mono = this.monogram(name);
    try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, mono); } catch { /* ignore */ }
    return mono;
  },
};
