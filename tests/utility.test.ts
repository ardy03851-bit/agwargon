import { describe, expect, it } from 'vitest';
import { utilityTools } from '../electron/services/tools/utility';
import type { ToolCtx } from '../electron/services/tools/types';

const ctx = {
  workspace: process.cwd(), allowShell: false, allowNetwork: false,
  resolvePath: (p: string) => p, log: () => {},
} as ToolCtx;

const run = (name: string, args: Record<string, unknown>) => {
  const tool = utilityTools.find((t) => t.name === name);
  if (!tool) throw new Error(`missing tool ${name}`);
  return tool.run(args, ctx) as Promise<any>;
};

describe('utility tools', () => {
  it('evaluates arithmetic with functions and precedence', async () => {
    expect((await run('math_evaluate', { expression: '2 + 3 * 4' })).value).toBe(14);
    expect((await run('math_evaluate', { expression: 'sqrt(16) + max(2, 9) ^ 2' })).value).toBe(85);
    await expect(run('math_evaluate', { expression: 'process.exit(1)' })).rejects.toThrow();
  });

  it('transforms casing', async () => {
    expect((await run('text_transform', { text: 'hello world', mode: 'snake' })).output).toBe('hello_world');
    expect((await run('text_transform', { text: 'hello world', mode: 'pascal' })).output).toBe('HelloWorld');
  });

  it('round-trips ciphers and number bases', async () => {
    const encoded = (await run('convert_cipher', { text: 'SOS help', cipher: 'morse', mode: 'encode' })).output;
    expect((await run('convert_cipher', { text: encoded, cipher: 'morse', mode: 'decode' })).output).toBe('sos help');
    expect((await run('convert_number_base', { value: '255' })).output).toBe('ff');
    expect((await run('convert_number_base', { value: 'ff', fromBase: 16, toBase: 2 })).output).toBe('11111111');
  });

  it('computes statistics', async () => {
    const stats = await run('math_statistics', { numbers: [2, 4, 4, 4, 5, 5, 7, 9] });
    expect(stats.mean).toBe(5);
    expect(stats.median).toBe(4.5);
    expect(stats.mode).toEqual([4]);
  });

  it('flattens and rebuilds nested JSON', async () => {
    const flat = await run('data_flatten_json', { json: { a: { b: [1, 2] }, c: true } });
    expect(flat.output['a.b.1']).toBe(2);
    const nested = await run('data_unflatten_json', { json: flat.output });
    expect(nested.output).toEqual({ a: { b: [1, 2] }, c: true });
  });

  it('redacts secrets', async () => {
    const out = await run('text_redact', { text: 'mail me at a@b.com with sk-abcdefghijklmnop' });
    expect(out.output).not.toContain('a@b.com');
    expect(out.counts.emails).toBe(1);
    expect(out.counts.keys).toBe(1);
  });

  it('generates passwords of the requested length', async () => {
    const out = await run('crypto_password', { length: 32, excludeAmbiguous: true });
    expect(out.password).toHaveLength(32);
    expect(out.entropyBits).toBeGreaterThan(100);
  });

  it('explains cron expressions', async () => {
    const out = await run('time_cron_explain', { expression: '0 9 * * 1-5', count: 2 });
    expect(out.nextRuns.length).toBe(2);
    expect(out.summary).toContain('Monday');
  });
});
