import { app, BrowserWindow, ipcMain, dialog, shell, Menu, nativeTheme, session } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import { settingsService } from './services/settings';
import { secrets } from './services/secrets';
import { logos } from './services/logos';
import { llmService, inferCapabilities } from './services/llm';
import { mcpService, mcpToolName } from './services/mcp';
import { runSearch, searchStatus } from './services/search';
import { chats } from './services/chats';
import { executeTool, buildToolSchemas, toolInfos, toolCategories, getTool, GATEWAY_TOOLS } from './services/tools';
import { closeAllBrowserSessions } from './services/tools/browser';
import type { AppSettings, Chat, LlmStreamResult, LlmToolCall, LlmToolSchema, StreamEvent, StreamRequest, ToolRunRequest, Usage } from '../shared/types';

const isDev = Boolean(process.env.ELECTRON_RENDERER_URL);
let mainWindow: BrowserWindow | null = null;
let quitting = false;

/* ------------------------------ window setup ------------------------------ */

function rendererUrl(): string {
  const hash = process.env.AGW_START_HASH ? `#${process.env.AGW_START_HASH}` : '';
  return (process.env.ELECTRON_RENDERER_URL || `file://${path.join(__dirname, '../dist/index.html')}`) + hash;
}

function createWindow() {
  const settings = settingsService().get();
  mainWindow = new BrowserWindow({
    width: 1460,
    height: 940,
    minWidth: 980,
    minHeight: 640,
    show: false,
    frame: false,
    titleBarStyle: 'hidden',
    backgroundColor: settings.appearance?.density === 'compact' ? '#07080b' : '#050608',
    title: 'AGwargon',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: true,
      webSecurity: true,
      backgroundThrottling: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
    if (isDev) mainWindow?.webContents.openDevTools({ mode: 'detach' });
  });

  const send = (channel: string, payload: unknown) => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload);
  };

  mainWindow.on('maximize', () => send('win:maximized', true));
  mainWindow.on('unmaximize', () => send('win:maximized', false));
  mainWindow.on('enter-full-screen', () => send('win:maximized', true));
  mainWindow.on('leave-full-screen', () => send('win:maximized', false));

  mainWindow.on('close', (event) => {
    if (!quitting) {
      // Persist instantly on close, then let the window go.
      try { settingsService().flushSync(); } catch { /* ignore */ }
    }
    void event;
  });

  mainWindow.on('closed', () => { mainWindow = null; });

  // External links always open in the user's browser, never in-app.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });

  void mainWindow.loadURL(rendererUrl());
}

/* --------------------------------- MCP glue -------------------------------- */

const mcpToolIndex = new Map<string, { serverId: string; tool: string }>();

function syncMcpTools(serverId: string, tools: { name: string }[]) {
  for (const [key, value] of [...mcpToolIndex.entries()]) {
    if (value.serverId === serverId) mcpToolIndex.delete(key);
  }
  // Schemas are named from the server's display name, so the invocation index
  // must use the same name. Using the internal id here made every MCP tool
  // unreachable after the model called it.
  const serverName = settingsService().raw().mcpServers.find((server) => server.id === serverId)?.name || serverId;
  for (const tool of tools) {
    mcpToolIndex.set(mcpToolName(serverName, tool.name), { serverId, tool: tool.name });
  }
}

function mcpSchemas(): LlmToolSchema[] {
  const out: LlmToolSchema[] = [];
  const configs = settingsService().raw().mcpServers;
  for (const conn of mcpService().listConnections()) {
    if (conn.status !== 'ready') continue;
    const config = configs.find((s) => s.id === conn.id);
    if (config && config.enabled === false) continue;
    const serverName = config?.name || conn.id;
    const detailed = mcpService().get(conn.id)?.tools ?? [];
    for (const tool of detailed) {
      out.push({
        type: 'function',
        function: {
          name: mcpToolName(serverName, tool.name),
          description: `[MCP ${serverName}] ${tool.description || tool.name}`,
          parameters: (tool.inputSchema as Record<string, any>) || { type: 'object', properties: {} },
        },
      });
    }
  }
  return out;
}

function resolveMcpServer(ref: string) {
  const servers = settingsService().raw().mcpServers;
  const wanted = String(ref || '').trim();
  if (!wanted) throw new Error('Give the MCP server id or name.');
  const byId = servers.find((server) => server.id === wanted);
  if (byId) return byId;
  const matches = servers.filter((server) => server.name.toLowerCase() === wanted.toLowerCase());
  if (matches.length === 1) return matches[0];
  if (matches.length > 1) throw new Error(`More than one MCP server is named "${wanted}". Use its id instead.`);
  throw new Error(`MCP server "${wanted}" is not configured. Use mcp_server_list to see the available servers.`);
}

function mcpServerView(config: any, errorOverride?: string) {
  const conn = mcpService().get(config.id);
  return {
    id: config.id,
    name: config.name,
    transport: config.transport,
    enabled: config.enabled !== false,
    status: errorOverride ? 'error' : (conn?.status || 'idle'),
    error: errorOverride || conn?.error,
    command: config.command,
    url: config.url,
    autoStart: Boolean(config.autoStart),
    tools: (conn?.tools || []).map((tool) => ({ name: tool.name, description: tool.description })),
  };
}

/** Management surface exposed to agent tools. Keeping it here means the agent
 * uses the same settings, connection service and schema sync as the UI. */
function mcpToolApi() {
  return {
    list: () => settingsService().raw().mcpServers.map((config) => mcpServerView(config)),
    async add(input: Record<string, any>) {
      const settings = settingsService().raw();
      const name = String(input.name || '').trim();
      if (!name) throw new Error('A server name is required.');
      const transport = input.transport === 'http' || input.transport === 'stdio'
        ? input.transport
        : (input.command ? 'stdio' : 'http');
      const command = transport === 'stdio' ? String(input.command || '').trim() : undefined;
      const url = transport === 'http' ? String(input.url || '').trim() : undefined;
      if (transport === 'stdio' && !command) throw new Error('A stdio MCP server needs a command, for example npx.');
      if (transport === 'http' && !/^https?:\/\//i.test(url || '')) throw new Error('An HTTP MCP server needs an http(s) URL.');
      const idBase = `mcp_${name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40) || Date.now().toString(36)}`;
      let id = idBase;
      let suffix = 2;
      while (settings.mcpServers.some((server) => server.id === id)) id = `${idBase}_${suffix++}`;
      const asStringMap = (value: unknown) => value && typeof value === 'object'
        ? Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, val]) => [key, String(val)]))
        : undefined;
      const config: any = {
        id,
        name,
        transport,
        enabled: true,
        autoStart: Boolean(input.autoStart),
        description: input.description ? String(input.description) : undefined,
        command,
        args: Array.isArray(input.args) ? input.args.map((arg: unknown) => String(arg)) : undefined,
        url,
        headers: transport === 'http' ? asStringMap(input.headers) : undefined,
        env: transport === 'stdio' ? asStringMap(input.env) : undefined,
        createdAt: Date.now(),
      };
      settingsService().update({ mcpServers: [...settings.mcpServers, config] });
      let connected = false;
      let error: string | undefined;
      if (input.connect !== false) {
        try {
          const tools = await mcpService().connect(config);
          syncMcpTools(id, tools);
          connected = true;
        } catch (err: any) {
          error = String(err?.message || err);
          syncMcpTools(id, []);
        }
      }
      return { server: mcpServerView(config, error), connected, error };
    },
    async connect(ref: string) {
      const config = resolveMcpServer(ref);
      const tools = await mcpService().connect(config);
      syncMcpTools(config.id, tools);
      return mcpServerView(config);
    },
    async disconnect(ref: string) {
      const config = resolveMcpServer(ref);
      await mcpService().disconnect(config.id);
      syncMcpTools(config.id, []);
      return mcpServerView(config);
    },
  };
}

/* ----------------------------- tool execution ----------------------------- */

interface PendingApproval {
  resolve: (approved: boolean) => void;
  timer: NodeJS.Timeout;
}
const pendingApprovals = new Map<string, PendingApproval>();

function askApproval(init: { id: string; name: string; args: Record<string, unknown>; risk: string }): Promise<boolean> {
  if (!mainWindow || mainWindow.isDestroyed()) return Promise.resolve(false);
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pendingApprovals.delete(init.id);
      resolve(false);
    }, 120000);
    pendingApprovals.set(init.id, { resolve, timer });
    mainWindow?.webContents.send('tool:approval-request', init);
  });
}

ipcMain.handle('tool:approval-response', (_e, payload: { id: string; approved: boolean }) => {
  const pending = pendingApprovals.get(payload.id);
  if (pending) {
    clearTimeout(pending.timer);
    pendingApprovals.delete(payload.id);
    pending.resolve(Boolean(payload.approved));
    return { ok: true };
  }
  return { ok: false };
});

function ensureWorkspace(dir: string) {
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch (err: any) {
    console.warn('[workspace] could not create', dir, err?.message);
  }
}

function toolContext() {
  const settings = settingsService().raw();
  const workspace = settings.workspaceDir || app.getPath('documents');
  ensureWorkspace(workspace);
  return {
    workspace,
    allowShell: settings.tools.allowShell !== false,
    allowNetwork: settings.tools.allowNetwork !== false,
    resolvePath: (p: string) => {
      if (!p) return workspace;
      let out = p.trim();
      if (out === '~') out = app.getPath('home');
      else if (out.startsWith('~/')) out = path.join(app.getPath('home'), out.slice(2));
      return path.isAbsolute(out) ? path.normalize(out) : path.join(workspace, out);
    },
    log: (message: string) => { if (isDev) console.log('[tool]', message); },
    mcp: mcpToolApi(),
  };
}

/* ----------------------------------- IPC ---------------------------------- */

function registerIpc() {
  /* settings */
  ipcMain.handle('settings:get', () => settingsService().get());
  ipcMain.handle('settings:update', (_e, patch: Partial<AppSettings>) => {
    const next = settingsService().update(patch);
    // A server switched off must stop exposing tools straight away, otherwise
    // its tools stay callable until the next restart.
    if (Array.isArray(patch.mcpServers)) {
      for (const server of patch.mcpServers) {
        if (server && server.enabled === false) {
          void mcpService().disconnect(server.id).then(() => syncMcpTools(server.id, [])).catch(() => null);
        }
      }
    }
    return next;
  });
  ipcMain.handle('settings:setProviderKey', (_e, { id, key }: { id: string; key: string }) => settingsService().setProviderKey(id, key));
  ipcMain.handle('settings:addProvider', (_e, input: any) => settingsService().addProvider(input));
  ipcMain.handle('settings:updateProvider', (_e, { id, patch }: { id: string; patch: any }) => settingsService().updateProvider(id, patch));
  ipcMain.handle('settings:removeProvider', (_e, id: string) => settingsService().removeProvider(id));
  ipcMain.handle('settings:addModels', (_e, { providerId, models }: { providerId: string; models: any[] }) => settingsService().addModels(providerId, models));
  ipcMain.handle('settings:removeModel', (_e, { providerId, modelId }: { providerId: string; modelId: string }) => settingsService().removeModel(providerId, modelId));
  ipcMain.handle('settings:setSearchKey', (_e, { id, key }: { id: string; key: string }) => settingsService().setSearchKey(id, key));
  ipcMain.handle('settings:upsertSearchProvider', (_e, input: any) => settingsService().upsertSearchProvider(input));
  ipcMain.handle('settings:removeSearchProvider', (_e, id: string) => settingsService().removeSearchProvider(id));
  ipcMain.handle('settings:chooseWorkspace', async () => {
    const result = await dialog.showOpenDialog(mainWindow!, {
      title: 'Choose AGwargon workspace',
      properties: ['openDirectory', 'createDirectory'],
      defaultPath: settingsService().raw().workspaceDir,
    });
    if (result.canceled || !result.filePaths[0]) return null;
    return settingsService().update({ workspaceDir: result.filePaths[0] });
  });

  /* providers + streaming */
  ipcMain.handle('llm:stream', async (event, req: StreamRequest): Promise<LlmStreamResult> => {
    let text = '';
    let reasoning = '';
    let toolCalls: LlmToolCall[] | undefined;
    let usage: Usage | undefined;
    let finishReason: string | undefined;
    let error: string | undefined;
    const emit = (evt: StreamEvent) => {
      // Keep the terminal state locally as well as streaming it. The invoke
      // reply then carries a reliable copy even if a late IPC event races the
      // renderer's unsubscribe.
      if (evt.type === 'text') text += evt.delta;
      else if (evt.type === 'reasoning') reasoning += evt.delta;
      else if (evt.type === 'tool_calls') toolCalls = evt.calls;
      else if (evt.type === 'usage') usage = evt.usage;
      else if (evt.type === 'done') finishReason = evt.finishReason;
      else if (evt.type === 'error') error = evt.message;
      if (!event.sender.isDestroyed()) event.sender.send('llm:event', evt);
    };
    await llmService().stream(req, emit);
    return { ok: true, text, reasoning, toolCalls, usage, finishReason, error };
  });
  ipcMain.handle('llm:abort', (_e, requestId: string) => { llmService().abort(requestId); return { ok: true }; });
  ipcMain.handle('llm:abortAll', () => { llmService().abortAll(); return { ok: true }; });
  ipcMain.handle('llm:listModels', (_e, providerId: string) => llmService().listModels(providerId));
  ipcMain.handle('llm:testProvider', (_e, providerId: string) => llmService().testProvider(providerId));
  ipcMain.handle('llm:infer', (_e, modelId: string) => inferCapabilities(modelId));

  /* chats */
  ipcMain.handle('chats:list', () => chats.list());
  ipcMain.handle('chats:get', (_e, id: string) => chats.get(id));
  ipcMain.handle('chats:save', (_e, chat: Chat) => chats.save(chat));
  ipcMain.handle('chats:delete', (_e, id: string) => chats.delete(id));
  ipcMain.handle('chats:clear', () => chats.clearAll());
  ipcMain.handle('chats:search', (_e, query: string) => chats.search(query));
  ipcMain.handle('chats:export', async () => {
    const data = chats.exportAll();
    const result = await dialog.showSaveDialog(mainWindow!, {
      title: 'Export all conversations',
      defaultPath: path.join(app.getPath('documents'), `agwargon-chats-${new Date().toISOString().slice(0, 10)}.json`),
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (result.canceled || !result.filePath) return null;
    fs.writeFileSync(result.filePath, JSON.stringify(data, null, 2), 'utf8');
    return result.filePath;
  });

  /* tools */
  ipcMain.handle('tools:list', () => ({ tools: toolInfos(), categories: toolCategories(), gateway: GATEWAY_TOOLS.map((g) => g.name) }));
  ipcMain.handle('tools:schemas', (_e, opts: { disabled?: string[]; enabled?: string[]; exposeAll?: boolean }) => {
    const settings = settingsService().raw();
    return buildToolSchemas({
      disabled: opts?.disabled ?? settings.tools.disabled,
      enabled: opts?.enabled ?? settings.tools.enabled,
      exposeAll: opts?.exposeAll ?? settings.tools.exposeAll ?? false,
      extra: mcpSchemas(),
    });
  });
  ipcMain.handle('tools:run', async (_e, request: ToolRunRequest) => {
    const settings = settingsService().raw();
    const started = Date.now();
    const ctx = toolContext();

    /* Connected MCP tools are proxied to their server. */
    const mcpEntry = mcpToolIndex.get(request.name);
    if (mcpEntry) {
      const entry = mcpEntry;
      // MCP tools can write to real files, projects and game places, so strict
      // approval mode has to cover them too.
      if (settings.tools.approvalMode === 'strict') {
        const approved = await askApproval({
          id: request.callId || `appr_${Date.now()}`,
          name: request.name,
          args: request.args || {},
          risk: 'write',
        });
        if (!approved) {
          return { ok: false, name: request.name, error: 'Denied by the user.', denied: true, durationMs: Date.now() - started, risk: 'write' as any };
        }
      }
      try {
        const result = await mcpService().callTool(entry.serverId, entry.tool, request.args || {});
        return { ok: !result.isError, name: request.name, result: result.text, error: result.isError ? result.text : undefined, durationMs: Date.now() - started };
      } catch (err: any) {
        return { ok: false, name: request.name, error: String(err?.message || err), durationMs: Date.now() - started };
      }
    }

    const tool = getTool(request.name) || GATEWAY_TOOLS.find((g) => g.name === request.name);
    const risk = tool?.risk ?? 'safe';
    const needsApproval = settings.tools.approvalMode === 'strict'
      ? risk !== 'safe'
      : settings.tools.approvalMode === 'confirm' && risk === 'danger';
    if (needsApproval) {
      const approved = await askApproval({
        id: request.callId || `appr_${Date.now()}`,
        name: request.name,
        args: request.args || {},
        risk,
      });
      if (!approved) {
        return { ok: false, name: request.name, error: 'Denied by the user.', denied: true, durationMs: Date.now() - started, risk: risk as any };
      }
    }
    return executeTool(request.name, request.args || {}, ctx);
  });

  /* mcp */
  ipcMain.handle('mcp:connect', async (_e, serverId: string) => {
    const settings = settingsService().raw();
    const config = settings.mcpServers.find((s) => s.id === serverId);
    if (!config) throw new Error('MCP server not found');
    const tools = await mcpService().connect(config);
    syncMcpTools(config.id, tools);
    return tools;
  });
  ipcMain.handle('mcp:connectConfig', async (_e, config: any) => {
    const tools = await mcpService().connect(config);
    syncMcpTools(config.id, tools);
    return tools;
  });
  ipcMain.handle('mcp:disconnect', async (_e, serverId: string) => {
    await mcpService().disconnect(serverId);
    syncMcpTools(serverId, []);
    return { ok: true };
  });
  ipcMain.handle('mcp:list', () => mcpService().listConnections());
  ipcMain.handle('mcp:call', async (_e, { serverId, tool, args }: { serverId: string; tool: string; args: Record<string, unknown> }) => {
    return mcpService().callTool(serverId, tool, args || {});
  });

  /* search */
  ipcMain.handle('search:run', async (_e, { query, opts }: { query: string; opts?: any }) => runSearch(query, opts || {}));
  ipcMain.handle('search:status', () => searchStatus());

  /* logos */
  ipcMain.handle('logos:resolve', async (_e, { name, hint, force }: { name: string; hint?: string; force?: boolean }) => {
    try { return await logos.resolve(name, hint, force); } catch { return ''; }
  });

  /* app + window */
  ipcMain.handle('app:info', () => ({
    name: 'AGwargon',
    version: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    platform: process.platform,
    userData: app.getPath('userData'),
    workspace: settingsService().raw().workspaceDir,
  }));
  ipcMain.handle('app:openExternal', async (_e, url: string) => {
    if (!/^https?:\/\//i.test(url)) throw new Error('Only http(s) links can be opened');
    await shell.openExternal(url);
    return { ok: true };
  });
  ipcMain.handle('app:openPath', async (_e, target: string) => {
    const error = await shell.openPath(target);
    if (error) throw new Error(error);
    return { ok: true };
  });
  ipcMain.handle('app:reveal', (_e, target: string) => { shell.showItemInFolder(target); return { ok: true }; });
  ipcMain.handle('app:quit', () => { quitting = true; app.quit(); return { ok: true }; });
  ipcMain.handle('win:minimize', () => { mainWindow?.minimize(); return { ok: true }; });
  ipcMain.handle('win:maximize', () => {
    if (!mainWindow) return { maximized: false };
    if (mainWindow.isMaximized()) mainWindow.unmaximize(); else mainWindow.maximize();
    return { maximized: mainWindow.isMaximized() };
  });
  ipcMain.handle('win:close', () => { mainWindow?.close(); return { ok: true }; });
  ipcMain.handle('win:isMaximized', () => mainWindow?.isMaximized() ?? false);
}

/* --------------------------------- startup -------------------------------- */

// Hardware acceleration stays on: the composer's WebGL stroke effect needs it.
nativeTheme.themeSource = 'dark';

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    ensureWorkspace(settingsService().raw().workspaceDir);

    session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
      callback(['clipboard-read', 'clipboard-sanitized-write', 'notifications'].includes(permission));
    });

    registerIpc();

    mcpService().onStatus((serverId, status, error, tools) => {
      if (tools) syncMcpTools(serverId, tools);
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('mcp:status', {
          serverId, status, error,
          tools: tools?.map((t) => ({ name: t.name, description: t.description })),
        });
      }
    });

    createWindow();

    // Auto-start MCP servers marked autoStart once the window is ready.
    mainWindow?.webContents.on('console-message', (_e, level, message, line, sourceId) => {
      if (process.env.AGW_DEBUG) console.log(`[renderer:${level}] ${message} (${sourceId}:${line})`);
    });
    mainWindow?.webContents.once('did-finish-load', () => {
      const settings = settingsService().raw();
      for (const server of settings.mcpServers) {
        if (server.enabled && server.autoStart) {
          mcpService().connect(server)
            .then((tools) => syncMcpTools(server.id, tools))
            .catch((err) => console.warn('[mcp] autostart failed', server.name, err?.message));
        }
      }
    });

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  app.on('before-quit', () => {
    quitting = true;
    try { settingsService().flushSync(); } catch { /* ignore */ }
    closeAllBrowserSessions();
    void mcpService().disconnectAll();
    llmService().abortAll();
  });
}

process.on('uncaughtException', (err) => {
  console.error('[main] uncaught', err);
});
process.on('unhandledRejection', (reason) => {
  console.error('[main] unhandled rejection', reason);
});
