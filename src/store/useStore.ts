import { create } from 'zustand';
import type {
  AppSettings, Chat, ChatMessage, LlmToolSchema, ThoughtLevelId, ToolCallRecord, ToolInfo, Usage,
} from '../../shared/types';
import { api, uid } from '../lib/api';
import { appendTextBlock, appendToolBlocks } from '../lib/messageBlocks';
import { REASONING_BY_LEVEL, streamOnce, toLlmMessages } from '../lib/agent';
import type { ChatSummary } from '../../electron/preload';

export interface Toast {
  id: string;
  variant: 'info' | 'success' | 'error';
  title: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}

export interface StreamingState {
  active: boolean;
  aborted: boolean;
  messageId: string | null;
  step: number;
  cooldownUntil: number;
  cooldownReason?: string;
  label: string;
  superPass: number;
}

export interface PendingApproval {
  id: string;
  name: string;
  args: Record<string, unknown>;
  risk: string;
}

interface State {
  ready: boolean;
  bootError: string | null;
  settings: AppSettings | null;
  chats: ChatSummary[];
  chat: Chat | null;
  view: 'chat' | 'settings';
  settingsTab: string;
  streaming: StreamingState;
  pendingApproval: PendingApproval | null;
  toasts: Toast[];
  logos: Record<string, string>;
  toolCatalog: ToolInfo[] | null;
  toolCategories: { category: string; count: number; tools: string[] }[] | null;

  init: () => Promise<void>;
  refreshChats: () => Promise<void>;
  newChat: () => void;
  openChat: (id: string) => Promise<void>;
  deleteChat: (id: string) => Promise<void>;
  renameChat: (id: string, title: string) => Promise<void>;
  togglePin: (id: string) => Promise<void>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  reloadSettings: () => Promise<void>;
  setView: (view: 'chat' | 'settings', tab?: string) => void;
  setSettingsTab: (tab: string) => void;
  setThoughtLevel: (level: ThoughtLevelId) => Promise<void>;
  toggleSuper: () => Promise<void>;
  send: (text: string) => Promise<void>;
  stop: () => void;
  approve: (approved: boolean) => Promise<void>;
  pushToast: (toast: Omit<Toast, 'id'>) => void;
  dismissToast: (id: string) => void;
  resolveLogo: (key: string, name: string, hint?: string, force?: boolean) => Promise<void>;
  loadTools: () => Promise<void>;
  retryLast: () => Promise<void>;
}

const emptyStreaming: StreamingState = {
  active: false, aborted: false, messageId: null, step: 0,
  cooldownUntil: 0, label: '', superPass: 0,
};

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let saveQueue: Promise<unknown> = Promise.resolve();

function persist(chat: Chat) {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    saveQueue = saveQueue.then(() => api.chats.save(chat)).catch(() => null);
  }, 120);
}

function summaryFrom(chat: Chat): ChatSummary {
  const last = [...chat.messages].reverse().find((m) => m.content?.trim());
  return {
    id: chat.id,
    title: chat.title,
    updatedAt: chat.updatedAt,
    createdAt: chat.createdAt,
    messageCount: chat.messages.length,
    preview: (last?.content || '').replace(/\s+/g, ' ').slice(0, 140),
    projectId: chat.projectId,
    pinned: chat.pinned,
    modelId: chat.modelId,
  };
}

function titleFrom(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return 'New session';
  return clean.length > 52 ? `${clean.slice(0, 52)}…` : clean;
}

export const useStore = create<State>((set, get) => {
  function patchChat(mutator: (chat: Chat) => Chat) {
    const current = get().chat;
    if (!current) return null;
    const next = mutator(current);
    next.updatedAt = Date.now();
    set({ chat: next });
    persist(next);
    return next;
  }

  function patchMessage(messageId: string, mutator: (message: ChatMessage) => ChatMessage) {
    return patchChat((chat) => ({
      ...chat,
      messages: chat.messages.map((m) => (m.id === messageId ? mutator(m) : m)),
    }));
  }

  function refreshSummaries() {
    const chat = get().chat;
    if (!chat) return;
    const summary = summaryFrom(chat);
    set((state) => {
      const others = state.chats.filter((c) => c.id !== summary.id);
      return {
        chats: [summary, ...others].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt),
      };
    });
  }

  async function runAgent(chatId: string) {
    const settings = get().settings;
    if (!settings) return;
    const provider = settings.providers.find((p) => p.id === settings.activeProviderId);
    const model = provider?.models.find((m) => m.id === settings.activeModelId);
    if (!provider || !model) {
      get().pushToast({ variant: 'error', title: 'No model selected', message: 'Pick a provider and model before sending a message.' });
      return;
    }

    const maxSteps = settings.superMode ? settings.superMaxSteps : settings.maxAgentSteps;
    let schemas: LlmToolSchema[] = [];
    try { schemas = await api.tools.schemas(); } catch { schemas = []; }

    const level = settings.thoughtLevel;
    const superPasses = settings.superMode ? 2 : 0;

    const assistantId = uid('msg');
    const startedAt = Date.now();
    patchChat((chat) => ({
      ...chat,
      messages: [...chat.messages, {
        id: assistantId,
        role: 'assistant',
        content: '',
        reasoning: '',
        createdAt: Date.now(),
        providerId: provider.id,
        modelId: model.id,
        modelLabel: model.label || model.id,
        thoughtLevel: level,
        superMode: settings.superMode,
        toolCalls: [],
        blocks: [],
        steps: [],
      }],
    }));

    set({ streaming: { ...emptyStreaming, active: true, messageId: assistantId, label: 'Thinking' } });

    let usage: Usage | undefined;
    let finalError: string | undefined;
    let totalText = '';
    let targetId = assistantId;

    for (let pass = 0; pass <= superPasses; pass++) {
      let step = 0;
      let finished = false;
      let continuations = 0;
      let emptyRetries = 0;
      let afterTools = false;
      const passStart = Date.now();

      while (step < maxSteps && !finished) {
        if (get().streaming.aborted) break;
        step += 1;
        set((state) => ({ streaming: { ...state.streaming, step, label: step === 1 ? 'Thinking' : `Step ${step}` } }));

        const chat = get().chat;
        if (!chat) break;
        const messages = toLlmMessages(chat.messages);
        const reasoning = REASONING_BY_LEVEL[settings.thoughtLevel] ?? 'medium';
        const hasPriorText = Boolean(chat.messages.find((m) => m.id === targetId)?.content.trim());
        const joinWithBreak = afterTools;
        afterTools = false;
        let firstText = true;

        const result = await streamOnce({
          providerId: provider.id,
          modelId: model.id,
          messages,
          system: buildSystemPrompt(settings, model.label || model.id, pass),
          tools: model.supportsTools === false ? undefined : schemas,
          temperature: settings.temperature,
          maxTokens: settings.maxTokens,
          reasoning,
        }, {
          onText: (delta) => {
            const separator = firstText && joinWithBreak && hasPriorText ? '\n\n' : '';
            firstText = false;
            const addition = separator + delta;
            totalText += addition;
            patchMessage(targetId, (m) => ({
              ...m,
              content: m.content + addition,
              blocks: appendTextBlock(m.blocks, addition, uid('blk')),
            }));
          },
          onReasoning: (delta) => {
            patchMessage(targetId, (m) => ({ ...m, reasoning: (m.reasoning || '') + delta }));
          },
          onStart: () => {
            set((state) => ({ streaming: { ...state.streaming, cooldownUntil: 0, cooldownReason: undefined } }));
          },
          onCooldown: (until, reason) => {
            set((state) => ({ streaming: { ...state.streaming, cooldownUntil: until, cooldownReason: reason } }));
          },
        });

        if (result.usage) usage = result.usage;
        if (result.error) {
          finalError = result.error;
          patchMessage(targetId, (m) => ({ ...m, error: result.error }));
          break;
        }

        if (result.toolCalls.length) {
          const records: ToolCallRecord[] = result.toolCalls.map((call) => {
            let args: Record<string, any> = {};
            try { args = JSON.parse(call.arguments || '{}'); } catch { args = { raw: call.arguments }; }
            return { id: call.id, name: call.name, args, status: 'pending', startedAt: Date.now() };
          });
          patchMessage(targetId, (m) => ({
            ...m,
            toolCalls: [...(m.toolCalls || []), ...records],
            blocks: appendToolBlocks(m.blocks, records.map((r) => r.id), () => uid('blk')),
            steps: [...(m.steps || []), ...records.map((r) => ({
              id: uid('step'), kind: 'tool' as const, label: r.name, callId: r.id, at: Date.now(), status: 'running' as const,
            }))],
          }));

          for (const record of records) {
            if (get().streaming.aborted) break;
            patchMessage(targetId, (m) => ({
              ...m,
              toolCalls: (m.toolCalls || []).map((c) => (c.id === record.id ? { ...c, status: 'running' } : c)),
            }));
            const run = await api.tools.run({ name: record.name, args: record.args, callId: record.id, chatId });
            // A newly connected MCP server exposes new tools immediately.
            // Refresh the model's tool list before the next agent step.
            if (run.ok && ['mcp_server_add', 'mcp_server_connect', 'mcp_server_disconnect'].includes(record.name)) {
              try { schemas = await api.tools.schemas(); } catch { /* keep the previous list */ }
              await get().reloadSettings().catch(() => null);
            }
            const text = run.ok
              ? typeof run.result === 'string' ? run.result : JSON.stringify(run.result, null, 2)
              : undefined;
            patchMessage(targetId, (m) => ({
              ...m,
              toolCalls: (m.toolCalls || []).map((c) => (c.id === record.id
                ? {
                  ...c,
                  status: run.ok ? 'done' : run.denied ? 'denied' : 'error',
                  result: text ? text.slice(0, 20000) : undefined,
                  error: run.error,
                  endedAt: Date.now(),
                  durationMs: run.durationMs,
                  risk: run.risk,
                }
                : c)),
              // Match on the call id: two calls to the same tool used to share
              // a label and overwrite each other's status.
              steps: (m.steps || []).map((s) => (s.callId === record.id
                ? { ...s, status: run.ok ? 'done' as const : 'error' as const, detail: run.ok ? `${run.durationMs}ms` : run.error }
                : s)),
            }));
          }
          afterTools = true;
          continue;
        }

        /* The provider hit its output ceiling mid-answer: keep going in place. */
        if (result.finishReason === 'length' && continuations < 4 && !get().streaming.aborted) {
          continuations += 1;
          patchChat((chat) => ({
            ...chat,
            messages: [...chat.messages, {
              id: uid('msg'),
              role: 'user',
              hidden: true,
              createdAt: Date.now(),
              content: 'Your previous reply was cut off by the output limit. Continue from the exact point where it stopped, without repeating anything and without commentary about the cut.',
            }],
          }));
          continue;
        }

        /* An empty response is a provider failure, never a finished task. */
        if (!result.text.trim() && !result.toolCalls.length && !get().streaming.aborted) {
          if (emptyRetries < 2) {
            emptyRetries += 1;
            patchChat((chat) => ({
              ...chat,
              messages: [...chat.messages, {
                id: uid('msg'),
                role: 'user',
                hidden: true,
                createdAt: Date.now(),
                content: 'Your previous response ended without any visible answer or tool call. Continue now: either call the next tool you need or produce the full answer. Do not return an empty response.',
              }],
            }));
            continue;
          }
          finalError = 'The provider returned an empty response twice. This is usually a temporary model or provider issue — try again, or switch models.';
          patchMessage(targetId, (m) => ({ ...m, error: finalError }));
          break;
        }

        finished = true;
      }

      if (get().streaming.aborted) break;
      if (finalError) break;

      /* SUPER ULTRA extra passes: critique and improve the answer. */
      if (pass < superPasses) {
        const critique = `Review your previous answer as a demanding senior reviewer. The user asked:\n\n"""${get().chat?.messages.filter((m) => m.role === 'user').slice(-1)[0]?.content || ''}"""\n\nFind concrete weaknesses, missing verification, or unfinished work. Then produce the improved final answer only — no meta commentary about the review.`;
        patchChat((chat) => ({
          ...chat,
          messages: [...chat.messages, {
            id: uid('msg'), role: 'user', hidden: true, content: critique, createdAt: Date.now(),
          }],
        }));
        const next = uid('msg');
        patchChat((chat) => ({
          ...chat,
          messages: [...chat.messages, {
            id: next, role: 'assistant', content: '', reasoning: '', createdAt: Date.now(),
            providerId: provider.id, modelId: model.id, modelLabel: model.label || model.id,
            thoughtLevel: settings.thoughtLevel, superMode: true, toolCalls: [], blocks: [], steps: [],
          }],
        }));
        targetId = next;
        set((state) => ({ streaming: { ...state.streaming, messageId: next, superPass: pass + 1, label: `SUPER pass ${pass + 2}` } }));
      }

      void passStart;
    }

    const finalMessageId = get().streaming.messageId || assistantId;
    patchMessage(finalMessageId, (m) => ({
      ...m,
      usage,
      durationMs: Date.now() - startedAt,
      stopped: get().streaming.aborted || undefined,
    }));
    set({ streaming: { ...emptyStreaming } });
    refreshSummaries();
  }

  function buildSystemPrompt(settings: AppSettings, modelLabel: string, pass: number): string {
    const level = settings.thoughtLevel;
    const parts = [settings.systemPrompt];
    parts.push(`\nEnvironment: ${navigator.platform} desktop app, model ${modelLabel}. Workspace: ${settings.workspaceDir}.`);
    parts.push(`Thinking effort: ${level}. Be decisive; use tools to verify rather than guessing.`);
    if (!settings.systemPrompt.includes('Never describe a tool as broken')) {
      parts.push('Tool discipline: read the exact error and adapt once. If two attempts fail for the same environment reason, stop investigating the environment, state the real error, and ask one focused question or use another working route. Never describe a tool as broken because another tool failed, and never inspect AGwargon itself unless the user asked you to debug the app. For MCP work, use mcp_server_list, mcp_server_add and mcp_server_connect; ask for the command or URL if it was not provided.');
    }
    if (settings.superMode) {
      parts.push(`SUPER ULTRA AI THING is active. Work in passes: plan, execute, critique, verify. Do not stop at a first draft when verification is possible. This is pass ${pass + 1}.`);
    }
    if (!settings.tools.allowNetwork) parts.push('Network access is disabled: avoid web tools and report what you would need.');
    return parts.join('\n');
  }

  return {
    ready: false,
    bootError: null,
    settings: null,
    chats: [],
    chat: null,
    view: 'chat',
    settingsTab: 'general',
    streaming: { ...emptyStreaming },
    pendingApproval: null,
    toasts: [],
    logos: {},
    toolCatalog: null,
    toolCategories: null,

    async init() {
      try {
        const [settings, chatList] = await Promise.all([api.settings.get(), api.chats.list()]);
        const hash = (typeof location !== 'undefined' ? location.hash : '').replace(/^#\/?/, '');
        const [hview, htab] = hash.split('/');
        set({
          settings,
          chats: chatList,
          ready: true,
          ...(hview === 'settings' ? { view: 'settings' as const, settingsTab: htab || 'general' } : {}),
        });

        if (import.meta.env.DEV && hash === 'demo') {
          const now = Date.now();
          const demo: Chat = {
            id: 'demo-chat', title: 'Audit the packaging suppliers', createdAt: now - 90000, updatedAt: now,
            messages: [
              { id: 'd1', role: 'user', content: 'Look through my workspace, find any packaging supplier notes, and summarise what needs chasing this week.', createdAt: now - 88000 },
              {
                id: 'd2', role: 'assistant', content: '', reasoning: 'The user wants a supplier audit. I should list the workspace first, then read the notes, then produce a short list of actions with owners and dates.', createdAt: now - 86000,
                providerId: 'openai', modelId: 'gpt-4.1', modelLabel: 'GPT-4.1', thoughtLevel: 'medium', toolCalls: [], steps: [], durationMs: 8300,
                usage: { promptTokens: 4210, completionTokens: 812, totalTokens: 5022 },
              },
              {
                id: 'd3', role: 'assistant', createdAt: now - 40000, providerId: 'openai', modelId: 'gpt-4.1', modelLabel: 'GPT-4.1', thoughtLevel: 'high',
                content: '## Supplier audit\n\nI read **four** notes in `workspace/suppliers` and cross-checked the quotes against the delivery log.\n\n### What needs chasing\n\n1. **Manchester Packaging Co.** — quote expired on the 18th, needs a refresh before Friday.\n2. **Northline Cartons** — lead time slipped from 6 to 11 days; ask for a split shipment.\n3. **EcoWrap** — samples arrived but nobody has signed off the recyclability certificate.\n\n> The Manchester quote is the only one with a hard deadline this week.\n\n```ts\nconst chase = suppliers.filter((s) => s.quoteExpired || s.leadTimeDays > 9);\nconsole.log(chase.map((s) => s.name));\n```\n\nEverything else is on track, and the delivery log shows no missed shipments in the last 30 days.',
                blocks: [
                  { id: 'db1', kind: 'text', text: 'I read **four** notes in `workspace/suppliers` and cross-checked the quotes against the delivery log.' },
                  { id: 'db2', kind: 'tool', callId: 't1' },
                  { id: 'db3', kind: 'tool', callId: 't2' },
                  { id: 'db4', kind: 'text', text: '### What needs chasing\n\n1. **Manchester Packaging Co.** — quote expired on the 18th, needs a refresh before Friday.\n2. **Northline Cartons** — lead time slipped from 6 to 11 days; ask for a split shipment.\n3. **EcoWrap** — samples arrived but nobody has signed off the recyclability certificate.\n\n> The Manchester quote is the only one with a hard deadline this week.\n\n```ts\nconst chase = suppliers.filter((s) => s.quoteExpired || s.leadTimeDays > 9);\nconsole.log(chase.map((s) => s.name));\n```\n\nEverything else is on track, and the delivery log shows no missed shipments in the last 30 days.' },
                ],
                toolCalls: [
                  { id: 't1', name: 'fs_list', args: { path: 'workspace/suppliers' }, status: 'done', result: 'manchester.md\nnorthline.md\necowrap.md\ndelivery-log.csv', startedAt: now - 80000, endedAt: now - 79000, durationMs: 420, risk: 'safe' },
                  { id: 't2', name: 'fs_read', args: { path: 'workspace/suppliers/manchester.md' }, status: 'done', result: '# Manchester Packaging Co.\nQuote valid until 18 Dec. Lead time 7 days.', startedAt: now - 78000, endedAt: now - 77500, durationMs: 180, risk: 'safe' },
                ],
                steps: [
                  { id: 's1', kind: 'tool', label: 'fs_list', at: now - 80000, status: 'done', detail: '4 files' },
                  { id: 's2', kind: 'tool', label: 'fs_read', at: now - 78000, status: 'done', detail: '180ms' },
                ],
                usage: { promptTokens: 9120, completionTokens: 1480, totalTokens: 10600 }, durationMs: 12400,
              },
            ],
          };
          set({ chat: demo, view: 'chat' });
        }

        api.tools.onApprovalRequest((payload) => set({ pendingApproval: payload }));
        api.mcp.onStatus(() => { /* settings view refreshes on demand */ });
      } catch (err: any) {
        set({ ready: true, bootError: String(err?.message || err) });
      }
    },

    async refreshChats() {
      const list = await api.chats.list();
      set({ chats: list });
    },

    newChat() {
      const now = Date.now();
      const chat: Chat = {
        id: uid('chat'), title: 'New session', messages: [], createdAt: now, updatedAt: now,
        providerId: get().settings?.activeProviderId, modelId: get().settings?.activeModelId,
      };
      set({ chat, view: 'chat' });
    },

    async openChat(id) {
      const chat = await api.chats.get(id);
      if (chat) set({ chat, view: 'chat' });
    },

    async deleteChat(id) {
      await api.chats.delete(id);
      set((state) => ({
        chats: state.chats.filter((c) => c.id !== id),
        chat: state.chat?.id === id ? null : state.chat,
      }));
    },

    async renameChat(id, title) {
      const current = get().chat?.id === id ? get().chat : await api.chats.get(id);
      if (!current) return;
      const next = { ...current, title: title.trim() || 'Untitled', updatedAt: Date.now() };
      await api.chats.save(next);
      if (get().chat?.id === id) set({ chat: next });
      await get().refreshChats();
    },

    async togglePin(id) {
      const current = get().chat?.id === id ? get().chat : await api.chats.get(id);
      if (!current) return;
      const next = { ...current, pinned: !current.pinned, updatedAt: Date.now() };
      await api.chats.save(next);
      if (get().chat?.id === id) set({ chat: next });
      await get().refreshChats();
    },

    async updateSettings(patch) {
      const settings = await api.settings.update(patch);
      set({ settings });
    },

    async reloadSettings() {
      const settings = await api.settings.get();
      set({ settings });
    },

    setView(view, tab) {
      set({ view, settingsTab: tab || get().settingsTab });
    },

    setSettingsTab(tab) {
      set({ settingsTab: tab });
    },

    async setThoughtLevel(level) {
      await get().updateSettings({ thoughtLevel: level });
    },

    async toggleSuper() {
      const settings = get().settings;
      if (!settings) return;
      await get().updateSettings({ superMode: !settings.superMode });
    },

    async send(text) {
      const trimmed = text.trim();
      if (!trimmed || get().streaming.active) return;
      let chat = get().chat;
      if (!chat) {
        const now = Date.now();
        chat = {
          id: uid('chat'), title: titleFrom(trimmed), messages: [], createdAt: now, updatedAt: now,
          providerId: get().settings?.activeProviderId, modelId: get().settings?.activeModelId,
        };
        set({ chat });
      }
      const isFirst = chat.messages.filter((m) => m.role === 'user').length === 0;
      const userMessage: ChatMessage = { id: uid('msg'), role: 'user', content: trimmed, createdAt: Date.now() };
      const next: Chat = {
        ...chat,
        title: isFirst ? titleFrom(trimmed) : chat.title,
        messages: [...chat.messages, userMessage],
        updatedAt: Date.now(),
      };
      set({ chat: next });
      await api.chats.save(next);
      await get().refreshChats();
      await runAgent(next.id);
    },

    stop() {
      set((state) => ({ streaming: { ...state.streaming, aborted: true } }));
      void api.llm.abortAll();
    },

    async approve(approved) {
      const pending = get().pendingApproval;
      if (!pending) return;
      set({ pendingApproval: null });
      await api.tools.approve(pending.id, approved);
    },

    pushToast(toast) {
      const id = uid('toast');
      set((state) => ({ toasts: [...state.toasts, { ...toast, id }] }));
    },

    dismissToast(id) {
      set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) }));
    },

    async resolveLogo(key, name, hint, force = false) {
      if (!force && get().logos[key]) return;
      try {
        const uri = await api.logos.resolve(name, hint, force);
        if (uri) set((state) => ({ logos: { ...state.logos, [key]: uri } }));
      } catch { /* monogram fallback renders instead */ }
    },

    async loadTools() {
      const data = await api.tools.list();
      set({ toolCatalog: data.tools, toolCategories: data.categories });
    },

    async retryLast() {
      const chat = get().chat;
      if (!chat) return;
      const lastUser = [...chat.messages].reverse().find((m) => m.role === 'user');
      if (!lastUser) return;
      const trimmed: ChatMessage[] = [];
      for (const m of chat.messages) {
        if (m.id === lastUser.id) { trimmed.push(m); break; }
        trimmed.push(m);
      }
      const next = { ...chat, messages: trimmed, updatedAt: Date.now() };
      set({ chat: next });
      await api.chats.save(next);
      await runAgent(next.id);
    },
  };
});
