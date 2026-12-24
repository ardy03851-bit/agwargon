import { describe, expect, it } from 'vitest';
import { renderMarkdown, firstCodeLanguage } from '../src/lib/markdown';

describe('renderMarkdown', () => {
  it('renders headings and lists', () => {
    const html = renderMarkdown('# Title\n\n- one\n- two');
    expect(html).toContain('<h1');
    expect(html).toContain('<li>one</li>');
  });

  it('strips scripts, iframes and inline handlers', () => {
    const html = renderMarkdown('<script>alert(1)</script>\n\n<iframe src="x"></iframe>\n\n<img src=x onerror="alert(1)">');
    expect(html.toLowerCase()).not.toContain('<script');
    expect(html.toLowerCase()).not.toContain('<iframe');
    expect(html).not.toContain('onerror=');
  });

  it('removes javascript: urls', () => {
    const html = renderMarkdown('[click](javascript:alert(1))');
    expect(html.toLowerCase()).not.toContain('javascript:');
  });

  it('wraps fenced code with a copy header', () => {
    const html = renderMarkdown('```ts\nconst a = 1;\n```');
    expect(html).toContain('code-block');
    expect(html).toContain('data-copy=');
    expect(html).toContain('<span>ts</span>');
  });

  it('handles empty input', () => {
    expect(renderMarkdown('')).toBe('');
  });
});

describe('firstCodeLanguage', () => {
  it('extracts a fence language', () => {
    expect(firstCodeLanguage('text\n```python\nprint(1)\n```')).toBe('python');
  });

  it('returns null when no fence exists', () => {
    expect(firstCodeLanguage('no code here')).toBeNull();
  });
});
