import { beforeEach, describe, expect, it, vi } from 'vitest';

const { state } = vi.hoisted(() => ({
  state: {
    settings: {
      defaultCooldownMs: 1,
      cooldownWait: true,
      cooldownMaxRetries: 3,
      providers: [
        {
          id: 'mock', name: 'Mock provider', kind: 'openai-compatible',
          baseUrl: 'https://mock.local/v1', secretKey: 'mock', authStyle: 'bearer',
          cooldownMs: 0,
          models: [{ id: 'mock-model', label: 'Mock model', supportsTools: true, reasoningStyle: 'none', cooldownMs: 0 }],
        },
      ],
    } as any,
  },
}));

vi.mock('../electron/services/settings', () => ({
  settingsService: () => ({ raw: () => state.settings }),
}));
vi.mock('../electron/services/secrets', () => ({
  secrets: { get: () => 'test-key', redact: (value: string) => value },
}));

import { LlmService } from '../electron/services/llm';

describe('cooldown pause and resume', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    state.settings.cooldownWait = true;
    state.settings.cooldownMaxRetries = 3;
    state.settings.defaultCooldownMs = 1;
  });

  it('waits through a 429 and then completes the same request', async () => {
    const sse = [
      'data: {"choices":[{"delta":{"content":"Resumed cleanly."}}]}',
      '',
      'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}',
      '',
      'data: [DONE]',
      '',
    ].join('\n');
    let calls = 0;
    globalThis.fetch = vi.fn(async () => {
      calls += 1;
      if (calls === 1) {
        return new Response(JSON.stringify({ error: { message: 'Rate limit reached' } }), {
          status: 429, headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(sse, { status: 200, headers: { 'content-type': 'text/event-stream' } });
    }) as any;

    const events: any[] = [];
    const service = new LlmService();
    const running = service.stream({
      requestId: 'req-cooldown', providerId: 'mock', modelId: 'mock-model',
      messages: [{ role: 'user', content: 'hello' }],
    }, (event) => events.push(event));

    await vi.advanceTimersByTimeAsync(2100);
    await running;

    expect(calls).toBe(2);
    const pause = events.find((event) => event.type === 'cooldown');
    expect(pause).toBeTruthy();
    expect(pause.reason).toContain('pausing');
    expect(events.some((event) => event.type === 'error')).toBe(false);
    expect(events.filter((event) => event.type === 'text').map((event) => event.delta).join('')).toBe('Resumed cleanly.');
    vi.useRealTimers();
  });

  it('does not pause when the setting is turned off', async () => {
    state.settings.cooldownWait = false;
    globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({ error: { message: 'Rate limit reached' } }), {
      status: 429, headers: { 'content-type': 'application/json' },
    })) as any;

    const events: any[] = [];
    await new LlmService().stream({
      requestId: 'req-no-wait', providerId: 'mock', modelId: 'mock-model',
      messages: [{ role: 'user', content: 'hello' }],
    }, (event) => events.push(event));

    expect(events.some((event) => event.type === 'cooldown')).toBe(false);
    expect(events.some((event) => event.type === 'error')).toBe(true);
    vi.useRealTimers();
  });
});

describe('finish reason handling', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    state.settings.cooldownWait = true;
    state.settings.defaultCooldownMs = 0;
  });

  it('reports an OpenAI length stop so the agent can continue', async () => {
    const sse = [
      'data: {"choices":[{"delta":{"content":"Two words"},"finish_reason":"length"}]}',
      '',
      'data: [DONE]',
      '',
    ].join('\n');
    globalThis.fetch = vi.fn(async () => new Response(sse, {
      status: 200, headers: { 'content-type': 'text/event-stream' },
    })) as any;

    const events: any[] = [];
    await new LlmService().stream({
      requestId: 'req-length', providerId: 'mock', modelId: 'mock-model',
      messages: [{ role: 'user', content: 'hello' }],
    }, (event) => events.push(event));

    const done = events.find((event) => event.type === 'done');
    expect(done).toBeTruthy();
    expect(done.finishReason).toBe('length');
    vi.useRealTimers();
  });
});
