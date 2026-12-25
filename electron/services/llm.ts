import type { ModelConfig, ProviderConfig, StreamEvent, StreamRequest, Usage } from '../../shared/types';
import { settingsService } from './settings';
import { secrets } from './secrets';

/** Canonical message shape shared with the renderer. */
export interface CanonMessage {
  role: 'user' | 'assistant' | 'tool' | 'system';
  content: string;
  reasoning?: string;
  toolCalls?: { id: string; name: string; arguments: string }[];
  toolCallId?: string;
  name?: string;
}

type Emit = (event: StreamEvent) => void;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function normalizeError(status: number, body: string): string {
  try {
    const parsed = JSON.parse(body);
    const msg = parsed?.error?.message || parsed?.message || parsed?.detail || parsed?.error;
    if (typeof msg === 'string') return msg;
  } catch { /* not json */ }
  const trimmed = body.replace(/\s+/g, ' ').slice(0, 400);
  if (status === 401) return `Authentication failed (401). Check the API key. ${trimmed}`;
  if (status === 403) return `Access denied (403). ${trimmed}`;
  if (status === 404) return `Endpoint not found (404). Check the base URL and model id. ${trimmed}`;
  if (status === 429) return `Rate limited (429). ${trimmed}`;
  return `Request failed (${status}). ${trimmed}`;
}

/** Map provider-specific stop reasons onto the small set the agent acts on. */
function normalizeFinishReason(reason?: string): string | undefined {
  if (!reason) return undefined;
  const value = reason.toLowerCase();
  if (value === 'length' || value.includes('max_token') || value.includes('max_output')) return 'length';
  if (value === 'tool_calls' || value === 'tool_use' || value === 'function_call') return 'tool_calls';
  if (value === 'stop' || value === 'end_turn' || value === 'complete' || value === 'completed') return 'stop';
  return reason;
}

function retryAfterMs(headers: Headers, body: string): number | null {
  const ra = headers.get('retry-after');
  if (ra) {
    const seconds = Number(ra);
    if (Number.isFinite(seconds)) return Math.max(500, seconds * 1000);
    const date = Date.parse(ra);
    if (Number.isFinite(date)) return Math.max(500, date - Date.now());
  }
  const m = body.match(/try again in ([\d.]+)\s*(s|ms|seconds?|milliseconds?)?/i);
  if (m) {
    const n = Number(m[1]);
    if (Number.isFinite(n)) return m[2] && m[2].toLowerCase().startsWith('ms') ? n : n * 1000;
  }
  return null;
}

class RateGate {
  private chains = new Map<string, Promise<void>>();
  private last = new Map<string, number>();

  async wait(key: string, cooldownMs: number, emit: (until: number) => void) {
    const prev = this.chains.get(key) ?? Promise.resolve();
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    this.chains.set(key, prev.then(() => gate));
    await prev;
    try {
      const now = Date.now();
      const gap = (this.last.get(key) ?? 0) + cooldownMs - now;
      if (cooldownMs > 0 && gap > 40) {
        emit(now + gap);
        await sleep(gap);
      }
      this.last.set(key, Date.now());
    } finally {
      release();
    }
  }
}

const rateGate = new RateGate();

function classify(model: ModelConfig) {
  return {
    tools: model.supportsTools !== false,
    vision: Boolean(model.supportsVision),
    reasoning: Boolean(model.supportsReasoning),
    style: model.reasoningStyle ?? 'none',
  };
}

function authHeaders(provider: ProviderConfig, key: string): Record<string, string> {
  const style = provider.authStyle ?? 'bearer';
  const h: Record<string, string> = { 'Content-Type': 'application/json' };
  if (style === 'bearer' && key) h.Authorization = `Bearer ${key}`;
  if (style === 'x-api-key' && key) h['x-api-key'] = key;
  if (provider.kind === 'anthropic') {
    if (key) h['x-api-key'] = key;
    h['anthropic-version'] = '2023-06-01';
  }
  const { extraBody, ...custom } = (provider.headers || {}) as Record<string, string>;
  return { ...h, ...custom };
}

function withQueryKey(url: string, key: string, style?: string) {
  if (style === 'query' && key) {
    const u = new URL(url);
    u.searchParams.set('key', key);
    return u.toString();
  }
  return url;
}

/** Rough capability inference for discovered models. */
export function inferCapabilities(id: string): Partial<ModelConfig> {
  const s = id.toLowerCase();
  const reasoning = /(^|[/\-_])(o1|o3|o4|r1|reason|thinking|qwq|deepseek-r1)/.test(s) || s.includes('reasoner');
  const vision = /(vision|4o|4\.1|gemini|claude|llava|pixtral|qwen2?\.?5?-vl|gpt-4-turbo)/.test(s);
  return {
    supportsReasoning: reasoning,
    reasoningStyle: reasoning ? (s.includes('claude') ? 'anthropic' : 'openai') : 'none',
    supportsVision: vision,
    supportsTools: !/embed|whisper|tts|dall-e|moderation|rerank/.test(s),
  };
}

export class LlmService {
  private controllers = new Map<string, AbortController>();

  abort(requestId: string) {
    this.controllers.get(requestId)?.abort();
    this.controllers.delete(requestId);
  }

  abortAll() {
    for (const c of this.controllers.values()) c.abort();
    this.controllers.clear();
  }

  async stream(req: StreamRequest, emit: Emit): Promise<void> {
    const controller = new AbortController();
    this.controllers.set(req.requestId, controller);
    const settings = settingsService().raw();
    const provider = settings.providers.find((p) => p.id === req.providerId);
    if (!provider) {
      emit({ requestId: req.requestId, type: 'error', message: 'Provider not found. Open Settings → Providers.' });
      return;
    }
    const model = provider.models.find((mm) => mm.id === req.modelId) || {
      id: req.modelId, label: req.modelId, supportsTools: true, reasoningStyle: 'none',
    } as ModelConfig;

    const key = secrets.get(provider.secretKey);
    if (!key && provider.kind !== 'openai-compatible') {
      emit({ requestId: req.requestId, type: 'error', message: `No API key stored for ${provider.name}. Add one in Settings → Providers.` });
      return;
    }
    if (!key && provider.kind === 'openai-compatible' && !/localhost|127\.0\.0\.1|0\.0\.0\.0/.test(provider.baseUrl)) {
      emit({ requestId: req.requestId, type: 'error', message: `No API key stored for ${provider.name}. Add one in Settings → Providers.` });
      return;
    }

    // Interval between calls: model override, then provider override, then the
    // global default. A zero or missing value inherits the next level.
    const modelCooldown = Math.max(0, model.cooldownMs ?? 0);
    const providerCooldown = Math.max(0, provider.cooldownMs ?? 0);
    const defaultCooldown = Math.max(0, Number(settings.defaultCooldownMs) || 0);
    const cooldown = modelCooldown || providerCooldown || defaultCooldown;
    const waitOutLimits = settings.cooldownWait !== false;
    const maxPauses = Math.min(20, Math.max(0, Math.floor(Number(settings.cooldownMaxRetries) || 0)));
    const gateKey = `${provider.id}:${model.id}`;

    try {
      await rateGate.wait(gateKey, cooldown, (until) => {
        emit({ requestId: req.requestId, type: 'cooldown', until, reason: 'Waiting for the model cooldown', attempt: 0 });
      });
      if (controller.signal.aborted) return;
      emit({ requestId: req.requestId, type: 'start', at: Date.now() });

      let attempt = 0;
      // Retry loop handles 429 / 503 with provider-specified waits.
      for (;;) {
        attempt += 1;
        // Only retry if this attempt has not already streamed content to the
        // user; otherwise a retry would duplicate a partial answer.
        let produced = false;
        const attemptEmit: Emit = (event) => {
          if (event.type === 'text' || event.type === 'reasoning' || event.type === 'tool_calls') produced = true;
          emit(event);
        };
        try {
          if (provider.kind === 'anthropic') {
            await this.streamAnthropic(req, provider, model, key, attemptEmit, controller.signal);
          } else if (provider.kind === 'google') {
            await this.streamGoogle(req, provider, model, key, attemptEmit, controller.signal);
          } else {
            await this.streamOpenAI(req, provider, model, key, attemptEmit, controller.signal);
          }
          return;
        } catch (err: any) {
          if (controller.signal.aborted) return;
          const rawStatus = err?.statusCode as number | string | undefined;
          const status = typeof rawStatus === 'number' ? rawStatus : Number(rawStatus);
          const message = String(err?.message || err);
          const rateLimited = status === 429 || /rate.?limit|too many requests|quota exceeded|overloaded/i.test(message);
          const retryable = rateLimited || status === 503 || status === 502 || status === 500;
          if (retryable && !produced && waitOutLimits && attempt <= maxPauses) {
            // Pause calmly, show the countdown, then continue the same request.
            // Prefer the provider's Retry-After; otherwise use the configured
            // cooldown for rate limits and a short exponential backoff for outages.
            const backoff = rateLimited
              ? Math.max(defaultCooldown, 2000 * attempt)
              : Math.min(30000, 1500 * attempt * attempt);
            const waitMs = Math.min(180000, Math.max(Number(err?.waitMs) || 0, backoff));
            emit({
              requestId: req.requestId,
              type: 'cooldown',
              until: Date.now() + waitMs,
              reason: rateLimited ? 'Rate limited by the provider — pausing, then continuing' : 'Provider is busy — pausing, then continuing',
              attempt,
            });
            await sleep(waitMs);
            if (controller.signal.aborted) return;
            continue;
          }
          const baseMessage = secrets.redact(message);
          emit({
            requestId: req.requestId,
            type: 'error',
            message: retryable && waitOutLimits && !produced
              ? `${baseMessage} Paused and retried ${maxPauses} time${maxPauses === 1 ? '' : 's'}, but the provider is still limiting. Raise the retry limit in Settings → General.`
              : baseMessage,
            retryable,
            status,
          });
          return;
        }
      }
    } catch (err: any) {
      emit({ requestId: req.requestId, type: 'error', message: secrets.redact(String(err?.message || err)) });
    } finally {
      this.controllers.delete(req.requestId);
    }
  }

  private async requestWithRetryInfo(url: string, init: RequestInit): Promise<Response> {
    const res = await fetch(url, init);
    if (!res.ok) {
      const body = await res.text();
      const err: any = new Error(normalizeError(res.status, body));
      err.statusCode = res.status;
      const wait = retryAfterMs(res.headers, body);
      if (wait) err.waitMs = Math.min(60000, wait + 250);
      throw err;
    }
    return res;
  }

  /* ---------------------------- OpenAI compatible --------------------------- */
  private async streamOpenAI(
    req: StreamRequest, provider: ProviderConfig, model: ModelConfig,
    key: string, emit: Emit, signal: AbortSignal,
  ) {
    const msgs = (req.messages as CanonMessage[]);
    const caps = classify(model);
    const isReasoningFamily = /^o\d/.test(model.id) || /gpt-5/.test(model.id);

    const body: any = {
      model: model.id,
      messages: msgs.map((m) => this.toOpenAIMessage(m)),
      stream: true,
      stream_options: { include_usage: true },
    };
    if (caps.tools && req.tools && req.tools.length) {
      body.tools = req.tools;
      body.tool_choice = 'auto';
      body.parallel_tool_calls = true;
    }
    if (!isReasoningFamily) body.temperature = req.temperature ?? 0.45;
    const maxTok = Math.min(req.maxTokens ?? 8192, model.maxOutput ?? 32000);
    body[isReasoningFamily ? 'max_completion_tokens' : 'max_tokens'] = maxTok;

    if (caps.reasoning && req.reasoning && req.reasoning !== 'none') {
      if (isReasoningFamily || /deepseek|qwen|grok|glm/i.test(model.id)) {
        body.reasoning_effort = req.reasoning === 'high' ? 'high' : req.reasoning === 'medium' ? 'medium' : 'low';
      }
    }
    const extraBody = provider.extraBody || provider.headers?.extraBody;
    if (extraBody) {
      try { Object.assign(body, JSON.parse(extraBody)); } catch { /* ignore */ }
    }

    const url = withQueryKey(`${provider.baseUrl.replace(/\/$/, '')}/chat/completions`, key, provider.authStyle);
    const res = await this.requestWithRetryInfo(url, {
      method: 'POST',
      headers: authHeaders(provider, key),
      body: JSON.stringify(body),
      signal,
    });

    const reader = res.body?.getReader();
    if (!reader) throw new Error('Empty response stream from provider');
    const decoder = new TextDecoder();
    let buffer = '';
    let finished = false;
    const toolAcc = new Map<number, { id: string; name: string; arguments: string }>();
    let usage: Usage | null = null;
    let finishReason: string | undefined;

    while (!finished) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const raw of lines) {
        const line = raw.trim();
        if (!line || line.startsWith(':')) continue;
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (payload === '[DONE]') { finished = true; break; }
        let json: any;
        try { json = JSON.parse(payload); } catch { continue; }
        if (json.error) {
          const err: any = new Error(json.error.message || 'Provider error');
          err.statusCode = json.error.code || 400;
          throw err;
        }
        const choice = json.choices?.[0];
        if (choice) {
          const delta = choice.delta || {};
          const reasoning = delta.reasoning_content ?? delta.reasoning ?? delta.thinking;
          if (typeof reasoning === 'string' && reasoning) emit({ requestId: req.requestId, type: 'reasoning', delta: reasoning });
          if (typeof delta.content === 'string' && delta.content) emit({ requestId: req.requestId, type: 'text', delta: delta.content });
          if (Array.isArray(delta.tool_calls)) {
            for (const tc of delta.tool_calls) {
              const idx = typeof tc.index === 'number' ? tc.index : 0;
              const prev = toolAcc.get(idx) || { id: '', name: '', arguments: '' };
              toolAcc.set(idx, {
                id: tc.id || prev.id || `call_${idx}_${Date.now()}`,
                name: prev.name + (tc.function?.name || ''),
                arguments: prev.arguments + (tc.function?.arguments || ''),
              });
            }
          }
          if (choice.finish_reason) finishReason = normalizeFinishReason(choice.finish_reason);
        }
        if (json.usage) {
          usage = {
            promptTokens: json.usage.prompt_tokens,
            completionTokens: json.usage.completion_tokens,
            totalTokens: json.usage.total_tokens,
          };
        }
      }
    }

    if (toolAcc.size) {
      emit({ requestId: req.requestId, type: 'tool_calls', calls: [...toolAcc.values()].filter((c) => c.name) });
    }
    if (usage) emit({ requestId: req.requestId, type: 'usage', usage });
    emit({ requestId: req.requestId, type: 'done', finishReason });
  }

  private toOpenAIMessage(m: CanonMessage): any {
    if (m.role === 'tool') {
      return { role: 'tool', tool_call_id: m.toolCallId, content: m.content };
    }
    if (m.role === 'assistant' && m.toolCalls?.length) {
      return {
        role: 'assistant',
        content: m.content || null,
        tool_calls: m.toolCalls.map((t) => ({
          id: t.id, type: 'function',
          function: { name: t.name, arguments: t.arguments },
        })),
      };
    }
    return { role: m.role, content: m.content };
  }

  /* -------------------------------- Anthropic ------------------------------- */
  private async streamAnthropic(
    req: StreamRequest, provider: ProviderConfig, model: ModelConfig,
    key: string, emit: Emit, signal: AbortSignal,
  ) {
    const msgs = req.messages as CanonMessage[];
    const caps = classify(model);
    const systemParts = msgs.filter((m) => m.role === 'system').map((m) => m.content);
    if (req.system) systemParts.unshift(req.system);

    const anthropicMessages: any[] = [];
    for (const m of msgs) {
      if (m.role === 'system') continue;
      if (m.role === 'tool') {
        anthopicPushToolResult(anthropicMessages, m);
        continue;
      }
      if (m.role === 'assistant' && m.toolCalls?.length) {
        const blocks: any[] = [];
        if (m.content) blocks.push({ type: 'text', text: m.content });
        for (const t of m.toolCalls) {
          let input: unknown = {};
          try { input = JSON.parse(t.arguments || '{}'); } catch { input = {}; }
          blocks.push({ type: 'tool_use', id: t.id, name: t.name, input });
        }
        anthropicMessages.push({ role: 'assistant', content: blocks });
        continue;
      }
      anthropicMessages.push({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content });
    }

    const thinkingBudget = (() => {
      if (!caps.reasoning || !caps.style || caps.style !== 'anthropic') return 0;
      const level = req.reasoning ?? 'none';
      if (level === 'none' || level === 'low') return 0;
      return level === 'high' ? 8192 : 4096;
    })();

    const body: any = {
      model: model.id,
      max_tokens: Math.min(req.maxTokens ?? 8192, model.maxOutput ?? 16000),
      messages: anthropicMessages,
      stream: true,
    };
    if (systemParts.length) body.system = systemParts.join('\n\n');
    if (caps.tools && req.tools?.length) {
      body.tools = req.tools.map((t) => ({
        name: t.function.name,
        description: t.function.description,
        input_schema: t.function.parameters,
      }));
    }
    if (thinkingBudget > 0) {
      body.thinking = { type: 'enabled', budget_tokens: Math.min(thinkingBudget, body.max_tokens - 1024) };
      body.temperature = 1;
    } else {
      body.temperature = req.temperature ?? 0.45;
    }

    const url = `${provider.baseUrl.replace(/\/$/, '')}/messages`;
    const res = await this.requestWithRetryInfo(url, {
      method: 'POST', headers: authHeaders(provider, key), body: JSON.stringify(body), signal,
    });

    const reader = res.body?.getReader();
    if (!reader) throw new Error('Empty response stream from Anthropic');
    const decoder = new TextDecoder();
    let buffer = '';
    let usage: Usage | null = null;
    const blocks = new Map<number, { type: string; id?: string; name?: string; json: string }>();
    let stopReason: string | undefined;

    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const raw of lines) {
        const line = raw.trim();
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === '[DONE]') continue;
        let json: any;
        try { json = JSON.parse(payload); } catch { continue; }
        switch (json.type) {
          case 'content_block_start': {
            const b = json.content_block;
            blocks.set(json.index, {
              type: b.type,
              id: b.id,
              name: b.name,
              json: '',
            });
            break;
          }
          case 'content_block_delta': {
            const d = json.delta;
            const blk = blocks.get(json.index);
            if (d.type === 'text_delta') emit({ requestId: req.requestId, type: 'text', delta: d.text });
            else if (d.type === 'thinking_delta') emit({ requestId: req.requestId, type: 'reasoning', delta: d.thinking });
            else if (d.type === 'input_json_delta' && blk) blk.json += d.partial_json || '';
            break;
          }
          case 'message_delta': {
            if (json.delta?.stop_reason) stopReason = json.delta.stop_reason;
            if (json.usage) {
              usage = {
                promptTokens: json.usage.input_tokens,
                completionTokens: json.usage.output_tokens,
                totalTokens: (json.usage.input_tokens || 0) + (json.usage.output_tokens || 0),
              };
            }
            break;
          }
          case 'message_start': {
            const u = json.message?.usage;
            if (u) usage = { promptTokens: u.input_tokens, completionTokens: u.output_tokens, totalTokens: (u.input_tokens || 0) + (u.output_tokens || 0) };
            break;
          }
          case 'error': {
            const err: any = new Error(json.error?.message || 'Anthropic error');
            err.statusCode = 400;
            throw err;
          }
        }
      }
    }

    const calls = [...blocks.values()].filter((b) => b.type === 'tool_use' && b.name);
    if (calls.length) {
      emit({
        requestId: req.requestId,
        type: 'tool_calls',
        calls: calls.map((c) => ({ id: c.id || `tool_${Math.random().toString(36).slice(2)}`, name: c.name!, arguments: c.json || '{}' })),
      });
    }
    if (usage) emit({ requestId: req.requestId, type: 'usage', usage });
    emit({ requestId: req.requestId, type: 'done', finishReason: normalizeFinishReason(stopReason) });
  }

  /* --------------------------------- Gemini -------------------------------- */
  private async streamGoogle(
    req: StreamRequest, provider: ProviderConfig, model: ModelConfig,
    key: string, emit: Emit, signal: AbortSignal,
  ) {
    const msgs = req.messages as CanonMessage[];
    const caps = classify(model);
    const contents: any[] = [];
    const systemParts = msgs.filter((m) => m.role === 'system').map((m) => m.content);
    if (req.system) systemParts.unshift(req.system);

    for (const m of msgs) {
      if (m.role === 'system') continue;
      if (m.role === 'tool') {
        contents.push({
          role: 'user',
          parts: [{ functionResponse: { name: m.name || 'tool', response: { content: m.content } } }],
        });
        continue;
      }
      if (m.role === 'assistant' && m.toolCalls?.length) {
        const parts: any[] = [];
        if (m.content) parts.push({ text: m.content });
        for (const t of m.toolCalls) {
          let args: any = {};
          try { args = JSON.parse(t.arguments || '{}'); } catch { args = {}; }
          parts.push({ functionCall: { name: t.name, args } });
        }
        contents.push({ role: 'model', parts });
        continue;
      }
      contents.push({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] });
    }

    const body: any = {
      contents,
      generationConfig: {
        temperature: req.temperature ?? 0.45,
        maxOutputTokens: Math.min(req.maxTokens ?? 8192, model.maxOutput ?? 8192),
      },
    };
    if (systemParts.length) body.systemInstruction = { parts: [{ text: systemParts.join('\n\n') }] };
    if (caps.tools && req.tools?.length) {
      body.tools = [{
        functionDeclarations: req.tools.map((t) => ({
          name: t.function.name,
          description: t.function.description,
          parameters: sanitizeGoogleSchema(t.function.parameters),
        })),
      }];
    }
    if (caps.reasoning && req.reasoning && req.reasoning !== 'none') {
      body.generationConfig.thinkingConfig = {
        thinkingBudget: req.reasoning === 'high' ? 8192 : req.reasoning === 'medium' ? 4096 : 1024,
        includeThoughts: true,
      };
    }

    const base = provider.baseUrl.replace(/\/$/, '');
    const url = `${base}/models/${encodeURIComponent(model.id)}:streamGenerateContent?alt=sse`;
    const res = await this.requestWithRetryInfo(url, {
      method: 'POST',
      headers: { ...authHeaders(provider, key), 'x-goog-api-key': key },
      body: JSON.stringify(body),
      signal,
    });

    const reader = res.body?.getReader();
    if (!reader) throw new Error('Empty response stream from Gemini');
    const decoder = new TextDecoder();
    let buffer = '';
    let usage: Usage | null = null;
    let finishReason: string | undefined;
    const calls: { id: string; name: string; arguments: string }[] = [];

    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const raw of lines) {
        const line = raw.trim();
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === '[DONE]') continue;
        let json: any;
        try { json = JSON.parse(payload); } catch { continue; }
        if (json.error) {
          const err: any = new Error(json.error.message || 'Gemini error');
          err.statusCode = json.error.code || 400;
          throw err;
        }
        const cand = json.candidates?.[0];
        if (cand?.finishReason) finishReason = normalizeFinishReason(cand.finishReason);
        for (const part of cand?.content?.parts ?? []) {
          if (part.thought && part.text) emit({ requestId: req.requestId, type: 'reasoning', delta: part.text });
          else if (part.text) emit({ requestId: req.requestId, type: 'text', delta: part.text });
          if (part.functionCall) {
            calls.push({
              id: `call_${calls.length}_${Date.now()}`,
              name: part.functionCall.name,
              arguments: JSON.stringify(part.functionCall.args ?? {}),
            });
          }
        }
        if (json.usageMetadata) {
          usage = {
            promptTokens: json.usageMetadata.promptTokenCount,
            completionTokens: json.usageMetadata.candidatesTokenCount,
            totalTokens: json.usageMetadata.totalTokenCount,
          };
        }
      }
    }
    if (calls.length) emit({ requestId: req.requestId, type: 'tool_calls', calls });
    if (usage) emit({ requestId: req.requestId, type: 'usage', usage });
    emit({ requestId: req.requestId, type: 'done', finishReason });
  }

  /* ------------------------------- Discovery -------------------------------- */
  async listModels(providerId: string): Promise<{ ok: boolean; models: string[]; message: string; latencyMs: number }> {
    const provider = settingsService().raw().providers.find((p) => p.id === providerId);
    if (!provider) return { ok: false, models: [], message: 'Provider not found', latencyMs: 0 };
    const key = secrets.get(provider.secretKey);
    const started = Date.now();
    try {
      let models: string[] = [];
      if (provider.kind === 'anthropic') {
        const res = await fetch(`${provider.baseUrl.replace(/\/$/, '')}/models?limit=100`, {
          headers: authHeaders(provider, key),
        });
        if (!res.ok) throw new Error(normalizeError(res.status, await res.text()));
        const json: any = await res.json();
        models = (json.data ?? []).map((d: any) => d.id).filter(Boolean);
      } else if (provider.kind === 'google') {
        const res = await fetch(`${provider.baseUrl.replace(/\/$/, '')}/models?pageSize=200`, {
          headers: { 'x-goog-api-key': key },
        });
        if (!res.ok) throw new Error(normalizeError(res.status, await res.text()));
        const json: any = await res.json();
        models = (json.models ?? [])
          .filter((mm: any) => (mm.supportedGenerationMethods ?? []).includes('generateContent'))
          .map((mm: any) => String(mm.name).replace(/^models\//, ''));
      } else {
        const res = await fetch(withQueryKey(`${provider.baseUrl.replace(/\/$/, '')}/models`, key, provider.authStyle), {
          headers: authHeaders(provider, key),
        });
        if (!res.ok) throw new Error(normalizeError(res.status, await res.text()));
        const json: any = await res.json();
        const arr = Array.isArray(json) ? json : json.data ?? json.models ?? [];
        models = arr.map((d: any) => d.id || d.name || d.model).filter(Boolean).map(String);
      }
      models.sort();
      return { ok: true, models, message: `Found ${models.length} models`, latencyMs: Date.now() - started };
    } catch (err: any) {
      return { ok: false, models: [], message: secrets.redact(String(err?.message || err)), latencyMs: Date.now() - started };
    }
  }

  async testProvider(providerId: string): Promise<{ ok: boolean; message: string; models?: string[]; latencyMs?: number }> {
    const res = await this.listModels(providerId);
    if (res.ok) return { ok: true, message: `Connected · ${res.models.length} models · ${res.latencyMs}ms`, models: res.models, latencyMs: res.latencyMs };
    return { ok: false, message: res.message, latencyMs: res.latencyMs };
  }
}

function anthopicPushToolResult(list: any[], m: CanonMessage) {
  const block = {
    type: 'tool_result',
    tool_use_id: m.toolCallId,
    content: m.content,
  };
  const last = list[list.length - 1];
  if (last && last.role === 'user' && Array.isArray(last.content) && last.content.every((b: any) => b.type === 'tool_result')) {
    last.content.push(block);
  } else {
    list.push({ role: 'user', content: [block] });
  }
}

/** Gemini rejects several JSON-schema keywords; strip them. */
function sanitizeGoogleSchema(schema: any): any {
  if (!schema || typeof schema !== 'object') return schema;
  const clone: any = Array.isArray(schema) ? [] : {};
  for (const [k, v] of Object.entries(schema)) {
    if (['additionalProperties', '$schema', '$id', 'default', 'examples', 'patternProperties', 'nullable'].includes(k)) continue;
    clone[k] = typeof v === 'object' && v !== null ? sanitizeGoogleSchema(v) : v;
  }
  return clone;
}

let llm: LlmService | null = null;
export function llmService(): LlmService {
  if (!llm) llm = new LlmService();
  return llm;
}
