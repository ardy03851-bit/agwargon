import { defineTool } from './types';
import { formatSearchResults, runSearch } from '../search';

const S = (props: Record<string, any>, required: string[] = []) => ({
  type: 'object' as const, properties: props, required, additionalProperties: false,
});
const pStr = (description: string, extra: Record<string, any> = {}) => ({ type: 'string', description, ...extra });
const pNum = (description: string) => ({ type: 'number', description });

export const searchTools = [
  defineTool({
    name: 'search_web', category: 'Search', risk: 'safe', core: true,
    description: 'Search the web with the configured search provider and return ranked results with titles, URLs and snippets.',
    params: S({
      query: pStr('What to search for'),
      limit: pNum('Number of results, default 8'),
      country: pStr('Two-letter country code, e.g. gb or us'),
      recency: pStr('Optional freshness filter: day | week | month | year'),
    }, ['query']),
    async run(a, ctx) {
      if (!ctx.allowNetwork) throw new Error('Network access is disabled in settings');
      const res = await runSearch(String(a.query), {
        limit: Number(a.limit) || 8,
        country: a.country ? String(a.country) : undefined,
        recency: a.recency ? String(a.recency) : undefined,
      });
      if (res.error) throw new Error(res.error);
      return {
        provider: res.provider,
        query: res.query,
        total: res.total,
        answer: res.answer,
        tookMs: res.tookMs,
        results: res.results,
        formatted: formatSearchResults(res),
      };
    },
  }),
  defineTool({
    name: 'search_news', category: 'Search', risk: 'safe',
    description: 'Search for recent news on a topic, biased to the last week, and return dated results.',
    params: S({ query: pStr('News topic'), limit: pNum('Results, default 8') }, ['query']),
    async run(a, ctx) {
      if (!ctx.allowNetwork) throw new Error('Network access is disabled in settings');
      const res = await runSearch(`${a.query} news`, { limit: Number(a.limit) || 8, recency: 'week' });
      if (res.error) throw new Error(res.error);
      return { provider: res.provider, query: res.query, results: res.results, formatted: formatSearchResults(res) };
    },
  }),
  defineTool({
    name: 'search_and_read', category: 'Search', risk: 'safe', core: true,
    description: 'Search the web, then fetch and extract the readable text of the top results. Use for research questions that need real source content.',
    params: S({ query: pStr('Search query'), pages: pNum('How many pages to read, default 3, max 5'), maxCharsPerPage: pNum('Cap per page, default 5000') }, ['query']),
    async run(a, ctx) {
      if (!ctx.allowNetwork) throw new Error('Network access is disabled in settings');
      const count = Math.min(Math.max(Number(a.pages) || 3, 1), 5);
      const res = await runSearch(String(a.query), { limit: count + 2 });
      if (res.error) throw new Error(res.error);
      const cap = Number(a.maxCharsPerPage) || 5000;
      const picked = res.results.filter((r) => r.url).slice(0, count);
      const pages = await Promise.all(picked.map(async (r) => {
        try {
          const resp = await fetch(r.url, { headers: { 'user-agent': 'Mozilla/5.0 AGwargon/1.0' } });
          const html = await resp.text();
          const text = html
            .replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ')
            .replace(/<\/(p|div|h[1-6]|li|tr)>/gi, '\n').replace(/<[^>]+>/g, ' ')
            .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
            .replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
          return { title: r.title, url: r.url, snippet: r.snippet, status: resp.status, text: text.slice(0, cap) };
        } catch (err: any) {
          return { title: r.title, url: r.url, snippet: r.snippet, error: String(err?.message || err) };
        }
      }));
      return { provider: res.provider, query: res.query, results: res.results, pages };
    },
  }),
];
