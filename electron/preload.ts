import { contextBridge, ipcRenderer } from 'electron';
import type {
  AppSettings, AppInfo, Chat, LlmStreamResult, LlmToolSchema, McpStatusEvent, ProviderTestResult,
  StreamEvent, StreamRequest, ToolInfo, ToolRunRequest, ToolRunResult,
} from '../shared/types';

function subscribe<T>(channel: string, handler: (payload: T) => void) {
  const listener = (_event: unknown, payload: T) => handler(payload);
  ipcRenderer.on(channel, listener as any);
  return () => { ipcRenderer.removeListener(channel, listener as any); };
}

export interface ChatSummary {
  id: string;
  title: string;
  updatedAt: number;
  createdAt: number;
  messageCount: number;
  preview: string;
  projectId?: string;
  pinned?: boolean;
  modelId?: string;
}

const api = {
  settings: {
    get: (): Promise<AppSettings> => ipcRenderer.invoke('settings:get'),
    update: (patch: Partial<AppSettings>): Promise<AppSettings> => ipcRenderer.invoke('settings:update', patch),
    setProviderKey: (id: string, key: string): Promise<AppSettings> => ipcRenderer.invoke('settings:setProviderKey', { id, key }),
    addProvider: (input: unknown): Promise<AppSettings> => ipcRenderer.invoke('settings:addProvider', input),
    updateProvider: (id: string, patch: unknown): Promise<AppSettings> => ipcRenderer.invoke('settings:updateProvider', { id, patch }),
    removeProvider: (id: string): Promise<AppSettings> => ipcRenderer.invoke('settings:removeProvider', id),
    addModels: (providerId: string, models: unknown[]): Promise<AppSettings> => ipcRenderer.invoke('settings:addModels', { providerId, models }),
    removeModel: (providerId: string, modelId: string): Promise<AppSettings> => ipcRenderer.invoke('settings:removeModel', { providerId, modelId }),
    setSearchKey: (id: string, key: string): Promise<AppSettings> => ipcRenderer.invoke('settings:setSearchKey', { id, key }),
    upsertSearchProvider: (input: unknown): Promise<AppSettings> => ipcRenderer.invoke('settings:upsertSearchProvider', input),
    removeSearchProvider: (id: string): Promise<AppSettings> => ipcRenderer.invoke('settings:removeSearchProvider', id),
    chooseWorkspace: (): Promise<AppSettings | null> => ipcRenderer.invoke('settings:chooseWorkspace'),
  },
  llm: {
    stream: (req: StreamRequest): Promise<LlmStreamResult> => ipcRenderer.invoke('llm:stream', req),
    abort: (requestId: string): Promise<{ ok: boolean }> => ipcRenderer.invoke('llm:abort', requestId),
    abortAll: (): Promise<{ ok: boolean }> => ipcRenderer.invoke('llm:abortAll'),
    listModels: (providerId: string): Promise<{ ok: boolean; models: string[]; message: string; latencyMs: number }> => ipcRenderer.invoke('llm:listModels', providerId),
    testProvider: (providerId: string): Promise<ProviderTestResult> => ipcRenderer.invoke('llm:testProvider', providerId),
    infer: (modelId: string): Promise<Record<string, unknown>> => ipcRenderer.invoke('llm:infer', modelId),
    onEvent: (handler: (event: StreamEvent) => void) => subscribe<StreamEvent>('llm:event', handler),
  },
  chats: {
    list: (): Promise<ChatSummary[]> => ipcRenderer.invoke('chats:list'),
    get: (id: string): Promise<Chat | null> => ipcRenderer.invoke('chats:get', id),
    save: (chat: Chat): Promise<ChatSummary> => ipcRenderer.invoke('chats:save', chat),
    delete: (id: string): Promise<boolean> => ipcRenderer.invoke('chats:delete', id),
    clear: (): Promise<number> => ipcRenderer.invoke('chats:clear'),
    search: (query: string): Promise<ChatSummary[]> => ipcRenderer.invoke('chats:search', query),
    export: (): Promise<string | null> => ipcRenderer.invoke('chats:export'),
  },
  tools: {
    list: (): Promise<{ tools: ToolInfo[]; categories: { category: string; count: number; tools: string[] }[]; gateway: string[] }> => ipcRenderer.invoke('tools:list'),
    schemas: (opts?: { disabled?: string[]; enabled?: string[]; exposeAll?: boolean }): Promise<LlmToolSchema[]> => ipcRenderer.invoke('tools:schemas', opts || {}),
    run: (request: ToolRunRequest): Promise<ToolRunResult> => ipcRenderer.invoke('tools:run', request),
    onApprovalRequest: (handler: (payload: { id: string; name: string; args: Record<string, unknown>; risk: string }) => void) =>
      subscribe('tool:approval-request', handler),
    approve: (id: string, approved: boolean): Promise<{ ok: boolean }> => ipcRenderer.invoke('tool:approval-response', { id, approved }),
  },
  mcp: {
    connect: (serverId: string): Promise<{ name: string; description?: string }[]> => ipcRenderer.invoke('mcp:connect', serverId),
    connectConfig: (config: unknown): Promise<{ name: string; description?: string }[]> => ipcRenderer.invoke('mcp:connectConfig', config),
    disconnect: (serverId: string): Promise<{ ok: boolean }> => ipcRenderer.invoke('mcp:disconnect', serverId),
    list: (): Promise<{ id: string; status: string; tools: { name: string; description?: string }[]; error?: string }[]> => ipcRenderer.invoke('mcp:list'),
    call: (serverId: string, tool: string, args: Record<string, unknown>): Promise<{ text: string; isError: boolean }> => ipcRenderer.invoke('mcp:call', { serverId, tool, args }),
    onStatus: (handler: (event: McpStatusEvent) => void) => subscribe<McpStatusEvent>('mcp:status', handler),
  },
  search: {
    run: (query: string, opts?: Record<string, unknown>) => ipcRenderer.invoke('search:run', { query, opts }),
    status: (): Promise<{ provider: string; configured: boolean }> => ipcRenderer.invoke('search:status'),
  },
  logos: {
    resolve: (name: string, hint?: string, force?: boolean): Promise<string> => ipcRenderer.invoke('logos:resolve', { name, hint, force }),
  },
  app: {
    info: (): Promise<AppInfo> => ipcRenderer.invoke('app:info'),
    openExternal: (url: string): Promise<{ ok: boolean }> => ipcRenderer.invoke('app:openExternal', url),
    openPath: (target: string): Promise<{ ok: boolean }> => ipcRenderer.invoke('app:openPath', target),
    reveal: (target: string): Promise<{ ok: boolean }> => ipcRenderer.invoke('app:reveal', target),
    quit: (): Promise<{ ok: boolean }> => ipcRenderer.invoke('app:quit'),
  },
  win: {
    minimize: (): Promise<{ ok: boolean }> => ipcRenderer.invoke('win:minimize'),
    maximize: (): Promise<{ maximized: boolean }> => ipcRenderer.invoke('win:maximize'),
    close: (): Promise<{ ok: boolean }> => ipcRenderer.invoke('win:close'),
    isMaximized: (): Promise<boolean> => ipcRenderer.invoke('win:isMaximized'),
    onMaximized: (handler: (maximized: boolean) => void) => subscribe<boolean>('win:maximized', handler),
  },
  platform: process.platform,
  versions: { electron: process.versions.electron, chrome: process.versions.chrome, node: process.versions.node },
};

export type AgwApi = typeof api;

contextBridge.exposeInMainWorld('agw', api);
