import type {
  ChatMessage, LlmMessage, LlmToolCall, LlmToolSchema, StreamEvent, StreamRequest, ThoughtLevelId, Usage,
} from '../../shared/types';
import { api, uid } from './api';

export interface StreamResult {
  text: string;
  reasoning: string;
  toolCalls: LlmToolCall[];
  usage?: Usage;
  error?: string;
  finishReason?: string;
}

export interface StreamHandlers {
  onText?: (delta: string, full: string) => void;
  onReasoning?: (delta: string, full: string) => void;
  onCooldown?: (until: number, reason?: string) => void;
  onStart?: () => void;
}

export const REASONING_BY_LEVEL: Record<ThoughtLevelId, 'none' | 'low' | 'medium' | 'high'> = {
  instant: 'none',
  low: 'low',
  medium: 'medium',
  high: 'high',
  ultra: 'high',
  super: 'high',
};

export function toLlmMessages(messages: ChatMessage[]): LlmMessage[] {
  const out: LlmMessage[] = [];
  for (const message of messages) {
    if (message.role === 'user') {
      out.push({ role: 'user', content: message.content });
      continue;
    }
    if (message.role === 'system') continue;
    if (message.role === 'tool') continue;
    if (message.role !== 'assistant') continue;
    const calls = (message.toolCalls || []).filter((c) => c.status !== 'denied');
    out.push({
      role: 'assistant',
      content: message.content || '',
      toolCalls: calls.length
        ? calls.map((c) => ({ id: c.id, name: c.name, arguments: JSON.stringify(c.args || {}) }))
        : undefined,
    });
    for (const call of calls) {
      if (call.result === undefined && !call.error) continue;
      out.push({
        role: 'tool',
        toolCallId: call.id,
        name: call.name,
        content: call.error ? `Error: ${call.error}` : String(call.result ?? ''),
      });
    }
  }
  return out;
}

export async function streamOnce(
  request: Omit<StreamRequest, 'requestId'>,
  handlers: StreamHandlers = {},
): Promise<StreamResult> {
  const requestId = uid('req');
  let text = '';
  let reasoning = '';
  const toolCalls: LlmToolCall[] = [];
  let usage: Usage | undefined;
  let error: string | undefined;
  let finishReason: string | undefined;

  const unsubscribe = api.llm.onEvent((event: StreamEvent) => {
    if (!event || event.requestId !== requestId) return;
    switch (event.type) {
      case 'start':
        handlers.onStart?.();
        break;
      case 'text':
        text += event.delta;
        handlers.onText?.(event.delta, text);
        break;
      case 'reasoning':
        reasoning += event.delta;
        handlers.onReasoning?.(event.delta, reasoning);
        break;
      case 'tool_calls':
        toolCalls.length = 0;
        toolCalls.push(...event.calls);
        break;
      case 'cooldown':
        handlers.onCooldown?.(event.until, event.reason);
        break;
      case 'usage':
        usage = event.usage;
        break;
      case 'error':
        error = event.message;
        break;
      case 'done':
        finishReason = event.finishReason;
        break;
      default:
        break;
    }
  });

  try {
    const final = await api.llm.stream({ ...request, requestId });
    // The invoke reply carries a final copy of the stream. Reconcile it with
    // the live events so a late tool call or the tail of an answer can never
    // be lost while this listener is being torn down.
    if (final?.text && final.text.length > text.length && final.text.startsWith(text)) {
      const delta = final.text.slice(text.length);
      text = final.text;
      handlers.onText?.(delta, text);
    }
    if (final?.reasoning && final.reasoning.length > reasoning.length && final.reasoning.startsWith(reasoning)) {
      const delta = final.reasoning.slice(reasoning.length);
      reasoning = final.reasoning;
      handlers.onReasoning?.(delta, reasoning);
    }
    if (final?.toolCalls?.length) {
      toolCalls.length = 0;
      toolCalls.push(...final.toolCalls);
    }
    if (final?.usage) usage = final.usage;
    if (final?.finishReason) finishReason = final.finishReason;
    if (final?.error) error = final.error;
  } catch (err: any) {
    error = error || String(err?.message || err);
  } finally {
    unsubscribe();
  }

  return { text, reasoning, toolCalls, usage, error, finishReason };
}

export function toolSchemasCache() {
  let cached: LlmToolSchema[] | null = null;
  let at = 0;
  return async (force = false): Promise<LlmToolSchema[]> => {
    if (!force && cached && Date.now() - at < 20000) return cached;
    cached = await api.tools.schemas();
    at = Date.now();
    return cached;
  };
}
