import { describe, expect, it, vi } from 'vitest';

const { state } = vi.hoisted(() => ({
  state: { listener: null as null | ((event: any) => void) },
}));

vi.mock('../src/lib/api', () => ({
  uid: () => 'req-test',
  api: {
    llm: {
      onEvent: (handler: (event: any) => void) => {
        state.listener = handler;
        return () => { state.listener = null; };
      },
      stream: async (request: any) => {
        state.listener?.({ requestId: request.requestId, type: 'text', delta: 'Hello ' });
        return {
          ok: true,
          text: 'Hello world',
          reasoning: 'thought',
          toolCalls: [{ id: 'call-1', name: 'read_file', arguments: '{"path":"a.txt"}' }],
          finishReason: 'tool_calls',
        };
      },
    },
  },
}));

import { streamOnce } from '../src/lib/agent';

describe('stream result reconciliation', () => {
  it('keeps the tail of the answer and final tool calls from the invoke result', async () => {
    const deltas: string[] = [];
    const result = await streamOnce({
      providerId: 'p', modelId: 'm', messages: [{ role: 'user', content: 'hi' }],
    }, {
      onText: (delta) => deltas.push(delta),
    });

    expect(deltas).toEqual(['Hello ', 'world']);
    expect(result.text).toBe('Hello world');
    expect(result.reasoning).toBe('thought');
    expect(result.finishReason).toBe('tool_calls');
    expect(result.toolCalls).toHaveLength(1);
    expect(result.toolCalls[0].name).toBe('read_file');
  });
});
