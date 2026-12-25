import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

/**
 * Provider / model / MCP logo resolution.
 *
 * Every entity gets a real mark where one exists, resolved through a chain of
 * sources and cached on disk as a data URI so it keeps working offline:
 *   1. an explicit data URI or image URL override
 *   2. a brand slug on the Simple Icons CDN
 *   3. unavatar.io (aggregates brand avatars and favicons)
 *   4. Google's favicon service at 128px
 *   5. DuckDuckGo's icon service
 *   6. Clearbit's company logo API
 *   7. a generated graphite monogram with a deterministic accent
 *
 * The brand for a model is inferred from its id/label family (gpt -> OpenAI,
 * claude -> Anthropic, gemini -> Google, and so on). When no family matches,
 * the provider's own domain is used, which is what makes custom providers and
 * custom model ids resolve to a sensible icon.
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
  literouter: 'literouter', microsoft: 'microsoft', nvidia: 'nvidia', baidu: 'baidu',
  tencent: 'tencent', bytedance: 'bytedance', alibaba: 'alibabacloud', amazon: 'amazonwebservices',
  huggingface: 'huggingface', replicate: 'replicate', groqcloud: 'groq',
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
  literouter: 'literouter.com', microsoft: 'microsoft.com', nvidia: 'nvidia.com',
  baidu: 'baidu.com', tencent: 'tencent.com', bytedance: 'bytedance.com',
  alibaba: 'alibabacloud.com', qwen: 'qwen.ai', amazon: 'aws.amazon.com',
  huggingface: 'huggingface.co', replicate: 'replicate.com', meta: 'meta.com',
};

/** Model id / label -> brand. Order matters: more specific patterns first. */
const MODEL_FAMILIES: { re: RegExp; slug: string; domain: string }[] = [
  { re: /\b(gpt|chatgpt|davinci|o1|o3|o4|codex)\b|gpt-|^o[1-9]/i, slug: 'openai', domain: 'openai.com' },
  { re: /claude|sonnet|opus|haiku/i, slug: 'anthropic', domain: 'anthropic.com' },
  { re: /gemini|gemma|palm|bard|google/i, slug: 'googlegemini', domain: 'gemini.google.com' },
  { re: /deepseek/i, slug: 'deepseek', domain: 'deepseek.com' },
  { re: /mistral|mixtral|codestral|pixtral|magistral/i, slug: 'mistralai', domain: 'mistral.ai' },
  { re: /llama|meta-|^meta\b/i, slug: 'meta', domain: 'meta.com' },
  { re: /qwen|qwq|qwen2|qwen3/i, slug: 'alibabacloud', domain: 'qwen.ai' },
  { re: /grok/i, slug: 'x', domain: 'x.ai' },
  { re: /command[- ]?r|cohere|aya/i, slug: 'cohere', domain: 'cohere.com' },
  { re: /\bphi[-\d]|microsoft|azure/i, slug: 'microsoft', domain: 'microsoft.com' },
  { re: /nvidia|nemotron/i, slug: 'nvidia', domain: 'nvidia.com' },
  { re: /\byi\b|01[- ]?ai/i, slug: '01ai', domain: '01.ai' },
  { re: /kimi|moonshot/i, slug: 'moonshotai', domain: 'moonshot.cn' },
  { re: /glm|zhipu|chatglm/i, slug: 'zhipu', domain: 'zhipuai.cn' },
  { re: /ernie|baidu/i, slug: 'baidu', domain: 'baidu.com' },
  { re: /hunyuan|tencent/i, slug: 'tencent', domain: 'tencent.com' },
  { re: /doubao|seed[- ]?\d|bytedance/i, slug: 'bytedance', domain: 'bytedance.com' },
  { re: /minimax|abab/i, slug: 'minimax', domain: 'minimaxi.com' },
  { re: /nova|titan|bedrock/i, slug: 'amazonwebservices', domain: 'aws.amazon.com' },
  { re: /perplexity|sonar/i, slug: 'perplexity', domain: 'perplexity.ai' },
  { re: /replicate/i, slug: 'replicate', domain: 'replicate.com' },
  { re: /huggingface|hf[- ]/i, slug: 'huggingface', domain: 'huggingface.co' },
  { re: /github|copilot/i, slug: 'github', domain: 'github.com' },
  { re: /brave/i, slug: 'brave', domain: 'brave.com' },
  { re: /tavily/i, slug: 'tavily', domain: 'tavily.com' },
  { re: /serper/i, slug: 'serper', domain: 'serper.dev' },
  { re: /exa/i, slug: 'exa', domain: 'exa.ai' },
  { re: /literouter/i, slug: 'literouter', domain: 'literouter.com' },
];

function normalizeKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function domainFromHint(hint?: string): { domain: string | null; slug: string | null; direct: string | null } {
  if (!hint) return { domain: null, slug: null, direct: null };
  const raw = hint.trim();
  if (!raw) return { domain: null, slug: null, direct: null };
  if (raw.startsWith('data:image/')) return { domain: null, slug: null, direct: raw };
  if (/^https?:\/\//i.test(raw) && /\.(png|jpe?g|svg|webp|ico)(\?|$)/i.test(raw)) {
    return { domain: null, slug: null, direct: raw };
  }
  if (raw.startsWith('slug:')) return { domain: null, slug: normalizeKey(raw.slice(5)), direct: null };
  if (raw.startsWith('domain:')) {
    const host = raw.slice(7).replace(/^https?:\/\//i, '').split('/')[0].split(':')[0];
    return { domain: host || null, slug: null, direct: null };
  }
  if (/^https?:\/\//i.test(raw)) {
    try {
      const host = new URL(raw).hostname.replace(/^www\./, '');
      return { domain: host, slug: null, direct: null };
    } catch { /* fall through */ }
  }
  if (/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(raw)) return { domain: raw.toLowerCase(), slug: null, direct: null };
  return { domain: null, slug: normalizeKey(raw), direct: null };
}

function familyFor(name: string) {
  const raw = name.toLowerCase();
  for (const family of MODEL_FAMILIES) {
    if (family.re.test(raw)) return family;
  }
  return null;
}

function brandFor(name: string, hint?: string): { slug: string | null; domain: string | null; direct: string | null } {
  const fromHint = domainFromHint(hint);
  if (fromHint.direct) return { slug: null, domain: null, direct: fromHint.direct };

  const family = familyFor(name);
  if (family) return { slug: family.slug, domain: family.domain, direct: null };

  const key = normalizeKey(name);
  const trimmed = key.replace(/(ai|inc|labs|api|proxy|server|cloud|search|models?|endpoint)$/, '');
  const slug = fromHint.slug || BUILTIN_SLUGS[key] || BUILTIN_SLUGS[trimmed] || trimmed || key;
  const domain = fromHint.domain
    || DOMAIN_HINTS[key]
    || DOMAIN_HINTS[trimmed]
    || null;
  return { slug: slug || null, domain: domain || null, direct: null };
}

async function grab(url: string, timeoutMs = 6500): Promise<{ data: Buffer; type: string } | null> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      redirect: 'follow',
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AGwargon/1.1' },
    });
    if (!res.ok) return null;
    const type = res.headers.get('content-type') || 'image/png';
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 96 || buf.length > 1_200_000) return null;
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

function isSvg(data: Buffer, type: string): boolean {
  return type.includes('svg') || data.subarray(0, 96).toString('utf8').includes('<svg');
}

export const logos = {
  monogram(name: string): string {
    return dataUri(Buffer.from(monogramSvg(name)), 'image/svg+xml');
  },

  /** Exposed for tests: best brand guess for a name plus optional hint. */
  brandFor,

  async resolve(name: string, hint?: string, force = false): Promise<string> {
    const brand = brandFor(name, hint);
    if (brand.direct) return brand.direct;

    const keyRaw = `${brand.slug || ''}|${brand.domain || ''}|v3`;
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
    if (brand.slug) candidates.push(`https://cdn.simpleicons.org/${encodeURIComponent(brand.slug)}`);
    if (brand.domain) {
      candidates.push(`https://unavatar.io/${encodeURIComponent(brand.domain)}?fallback=false`);
      candidates.push(`https://www.google.com/s2/favicons?domain=${encodeURIComponent(brand.domain)}&sz=128`);
      candidates.push(`https://icons.duckduckgo.com/ip3/${encodeURIComponent(brand.domain)}.ico`);
      candidates.push(`https://logo.clearbit.com/${encodeURIComponent(brand.domain)}`);
    }
    if (brand.slug && brand.slug !== brand.domain) {
      candidates.push(`https://unavatar.io/${encodeURIComponent(brand.slug)}?fallback=false`);
    }

    for (const url of candidates) {
      const got = await grab(url);
      if (!got) continue;
      if (isSvg(got.data, got.type)) {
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
