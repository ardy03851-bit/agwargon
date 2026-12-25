import { describe, expect, it } from 'vitest';
import { logos } from '../electron/services/logos';

describe('brand resolution', () => {
  it('maps model families to their real brand', () => {
    expect(logos.brandFor('gpt-4o-mini')).toMatchObject({ slug: 'openai', domain: 'openai.com' });
    expect(logos.brandFor('claude-sonnet-4')).toMatchObject({ slug: 'anthropic' });
    expect(logos.brandFor('deepseek-r1')).toMatchObject({ slug: 'deepseek' });
    expect(logos.brandFor('gemini-2.5-pro')).toMatchObject({ slug: 'googlegemini' });
    expect(logos.brandFor('llama-3.3-70b')).toMatchObject({ slug: 'meta' });
    expect(logos.brandFor('qwen3-coder')).toMatchObject({ slug: 'alibabacloud' });
  });

  it('resolves literouter as a provider brand', () => {
    expect(logos.brandFor('literouter')).toMatchObject({ slug: 'literouter', domain: 'literouter.com' });
  });

  it('uses a provider URL hint for unknown custom models', () => {
    const brand = logos.brandFor('my-private-model', 'https://api.literouter.com/v1');
    expect(brand.domain).toBe('api.literouter.com');
  });

  it('honours explicit data URIs and slug hints', () => {
    expect(logos.brandFor('anything', 'data:image/png;base64,abc').direct).toBe('data:image/png;base64,abc');
    expect(logos.brandFor('anything', 'slug:github').slug).toBe('github');
    expect(logos.brandFor('anything', 'domain:example.com').domain).toBe('example.com');
  });

  it('falls back to a deterministic monogram data URI', () => {
    const a = logos.monogram('Literal Router');
    expect(a.startsWith('data:image/svg+xml;base64,')).toBe(true);
    expect(logos.monogram('Literal Router')).toBe(a);
  });
});
