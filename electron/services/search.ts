import type { SearchProviderConfig } from '../../shared/types';
import { settingsService } from './settings';
import { secrets } from './secrets';

export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
  source?: string;
  published?: string;
  /** Extra structured fields (phone, email, address, category…). */
  meta?: Record<string, string | number | null | undefined>;
}

export interface SearchResponse {
  provider: string;
  query: string;
  results: SearchResult[];
  total?: number;
  answer?: string;
  tookMs: number;
  error?: string;
}

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36 AGwargon/1.0';

async function timed<T>(fn: () => Promise<T>): Promise<{ value: T; tookMs: number }> {
  const start = Date.now();
  const value = await fn();
  return { value, tookMs: Date.now() - start };
}

async function jsonFetch(url: string, init?: RequestInit) {
  const res = await fetch(url, {
    ...init,
    headers: { 'User-Agent': UA, ...(init?.headers || {}) },
    signal: AbortSignal.timeout(25000),
  });
  const text = await res.text();
  if (!res.ok) {
    let msg = text.slice(0, 300);
    try {
      const j = JSON.parse(text);
      msg = j.error?.message || j.message || j.error || msg;
    } catch { /* keep */ }
    throw new Error(`${res.status} ${msg}`);
  }
  try { return JSON.parse(text); } catch { return { raw: text }; }
}

function stripHtml(s: string): string {
  return s
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function runSearch(
  query: string,
  opts: { providerId?: string; limit?: number; country?: string; recency?: string } = {},
): Promise<SearchResponse> {
  const settings = settingsService().raw();
  const id = opts.providerId || settings.activeSearchId;
  const provider = settings.searchProviders.find((p) => p.id === id) || settings.searchProviders.find((p) => p.enabled);
  if (!provider) {
    return { provider: 'none', query, results: [], tookMs: 0, error: 'No search provider enabled. Add one in Settings → Search.' };
  }
  const key = provider.secretKey ? secrets.get(provider.secretKey) : '';
  const limit = Math.min(Math.max(opts.limit ?? 8, 1), 25);
  const country = (opts.country || provider.options?.country || 'ie').toLowerCase();
  const started = Date.now();

  try {
    switch (provider.kind) {
      case 'redai': {
        const params = new URLSearchParams({ q: query, country, limit: String(limit) });
        if (opts.recency) params.set('freshness', opts.recency);
        const data = await jsonFetch(`${provider.baseUrl}?${params}`, {
          headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
        });
        const results: SearchResult[] = (data.results || []).map((r: any) => ({
          title: r.name || r.title || r.domain || 'Result',
          url: r.url || (r.domain ? `https://${r.domain}` : ''),
          snippet: r.description || r.description_en || r.snippet || '',
          source: r.domain,
          published: r.updated,
          meta: {
            kind: r.kind,
            category: r.category,
            city: r.city,
            country: r.country,
            phone: r.phone,
            email: r.email,
            address: [r.street, r.city, r.postal_code].filter(Boolean).join(', ') || undefined,
            score: r.score,
            offers: Array.isArray(r.offer) ? r.offer.slice(0, 8).join('; ') : undefined,
          },
        }));
        return { provider: provider.name, query, results, total: data.total, tookMs: Date.now() - started };
      }
      case 'brave': {
        const url = `${provider.baseUrl}?q=${encodeURIComponent(query)}&count=${limit}`;
        const data = await jsonFetch(url, { headers: { 'X-Subscription-Token': key, Accept: 'application/json' } });
        const results: SearchResult[] = (data.web?.results || []).slice(0, limit).map((r: any) => ({
          title: r.title, url: r.url, snippet: r.description || '', source: r.profile?.name || r.meta_url?.hostname, published: r.age,
        }));
        return { provider: provider.name, query, results, tookMs: Date.now() - started };
      }
      case 'tavily': {
        const data = await jsonFetch(provider.baseUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            api_key: key, query, max_results: limit,
            search_depth: provider.options?.depth || 'basic',
            include_answer: true,
          }),
        });
        const results: SearchResult[] = (data.results || []).map((r: any) => ({
          title: r.title, url: r.url, snippet: r.content || '', published: r.published_date,
        }));
        return { provider: provider.name, query, results, answer: data.answer, tookMs: Date.now() - started };
      }
      case 'serper': {
        const data = await jsonFetch(provider.baseUrl, {
          method: 'POST',
          headers: { 'X-API-KEY': key, 'Content-Type': 'application/json' },
          body: JSON.stringify({ q: query, num: limit, gl: country }),
        });
        const results: SearchResult[] = (data.organic || []).slice(0, limit).map((r: any) => ({
          title: r.title, url: r.link, snippet: r.snippet || '', published: r.date,
        }));
        return { provider: provider.name, query, results, answer: data.answerBox?.answer, tookMs: Date.now() - started };
      }
      case 'exa': {
        const data = await jsonFetch(provider.baseUrl, {
          method: 'POST',
          headers: { 'x-api-key': key, 'Content-Type': 'application/json' },
          body: JSON.stringify({ query, numResults: limit, contents: { text: { maxCharacters: 900 } } }),
        });
        const results: SearchResult[] = (data.results || []).map((r: any) => ({
          title: r.title || r.url, url: r.url, snippet: (r.text || '').slice(0, 700), published: r.publishedDate,
        }));
        return { provider: provider.name, query, results, tookMs: Date.now() - started };
      }
      case 'duckduckgo': {
        const res = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`, {
          headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000),
        });
        const html = await res.text();
        const results: SearchResult[] = [];
        const re = /<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?(?:class="result__snippet"[^>]*>([\s\S]*?)<\/a>)?/g;
        let match: RegExpExecArray | null;
        while ((match = re.exec(html)) && results.length < limit) {
          let url = match[1];
          const m = url.match(/uddg=([^&]+)/);
          if (m) { try { url = decodeURIComponent(m[1]); } catch { /* keep */ } }
          results.push({ title: stripHtml(match[2]), url, snippet: stripHtml(match[3] || '') });
        }
        return { provider: provider.name, query, results, tookMs: Date.now() - started };
      }
      case 'searxng': {
        const url = `${provider.baseUrl.replace(/\/$/, '')}/search?q=${encodeURIComponent(query)}&format=json&language=en`;
        const data = await jsonFetch(url, { headers: key ? { Authorization: `Bearer ${key}` } : {} });
        const results: SearchResult[] = (data.results || []).slice(0, limit).map((r: any) => ({
          title: r.title, url: r.url, snippet: r.content || '', published: r.publishedDate,
        }));
        return { provider: provider.name, query, results, tookMs: Date.now() - started };
      }
      case 'google_cse': {
        const cx = provider.options?.cx || '';
        const url = `${provider.baseUrl}?key=${encodeURIComponent(key)}&cx=${encodeURIComponent(cx)}&q=${encodeURIComponent(query)}&num=${Math.min(limit, 10)}`;
        const data = await jsonFetch(url);
        const results: SearchResult[] = (data.items || []).map((r: any) => ({
          title: r.title, url: r.link, snippet: r.snippet || '',
        }));
        return { provider: provider.name, query, results, tookMs: Date.now() - started };
      }
      case 'perplexity': {
        const data = await jsonFetch(provider.baseUrl, {
          method: 'POST',
          headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: 'sonar',
            messages: [
              { role: 'system', content: 'Answer concisely with sourced facts.' },
              { role: 'user', content: query },
            ],
          }),
        });
        const answer = data.choices?.[0]?.message?.content || '';
        const citations: string[] = data.citations || [];
        const results: SearchResult[] = citations.map((u, i) => ({ title: `Source ${i + 1}`, url: u, snippet: '' }));
        return { provider: provider.name, query, results, answer, tookMs: Date.now() - started };
      }
      default: {
        // Generic JSON endpoint: GET baseUrl?q= with bearer auth.
        const data = await jsonFetch(`${provider.baseUrl}?q=${encodeURIComponent(query)}&limit=${limit}`, {
          headers: key ? { Authorization: `Bearer ${key}` } : {},
        });
        const arr = data.results || data.web?.results || data.data || [];
        const results: SearchResult[] = arr.slice(0, limit).map((r: any) => ({
          title: r.title || r.name || r.url,
          url: r.url || r.link || '',
          snippet: r.snippet || r.description || r.content || '',
        }));
        return { provider: provider.name, query, results, tookMs: Date.now() - started };
      }
    }
  } catch (err: any) {
    return {
      provider: provider.name, query, results: [], tookMs: Date.now() - started,
      error: secrets.redact(String(err?.message || err)),
    };
  }
}

export function formatSearchResults(res: SearchResponse): string {
  if (res.error) return `Search failed (${res.provider}): ${res.error}`;
  const lines: string[] = [];
  if (res.answer) lines.push(res.answer, '');
  if (!res.results.length) return `${res.answer || 'No results found.'}`;
  res.results.forEach((r, i) => {
    lines.push(`${i + 1}. ${r.title}`);
    lines.push(`   ${r.url}`);
    if (r.snippet) lines.push(`   ${r.snippet.replace(/\s+/g, ' ').slice(0, 500)}`);
    if (r.meta) {
      const meta = Object.entries(r.meta)
        .filter(([, v]) => v !== null && v !== undefined && v !== '')
        .map(([k, v]) => `${k}: ${v}`)
        .join(' · ');
      if (meta) lines.push(`   (${meta})`);
    }
    if (r.published) lines.push(`   Updated: ${r.published}`);
  });
  return lines.join('\n');
}

export function searchStatus(): { provider: string; configured: boolean } {
  const s = settingsService().raw();
  const active = s.searchProviders.find((p) => p.id === s.activeSearchId);
  return { provider: active?.name ?? 'None', configured: Boolean(active?.hasKey) };
}
