import { marked } from 'marked';

marked.setOptions({ gfm: true, breaks: true });

function sanitize(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, '')
    .replace(/<object[\s\S]*?<\/object>/gi, '')
    .replace(/ on[a-z]+\s*=\s*"[^"]*"/gi, '')
    .replace(/ on[a-z]+\s*=\s*'[^']*'/gi, '')
    .replace(/javascript:/gi, '');
}

/** Render markdown to HTML, decorating code blocks with a header and copy button. */
export function renderMarkdown(source: string): string {
  const raw = marked.parse(source || '', { async: false }) as string;
  const withCode = raw.replace(
    /<pre><code(?:\s+class="language-([\w-]+)")?>([\s\S]*?)<\/code><\/pre>/g,
    (_m, lang: string | undefined, body: string) => {
      const language = lang || 'text';
      return `<div class="code-block"><div class="code-head"><span>${language}</span><button class="code-copy" data-copy="${encodeURIComponent(body)}" type="button">Copy</button></div><pre><code>${body}</code></pre></div>`;
    },
  );
  return sanitize(withCode);
}

/** Extract the first fenced code block language, used for the composer hint. */
export function firstCodeLanguage(source: string): string | null {
  const m = source.match(/```(\w+)/);
  return m ? m[1] : null;
}
