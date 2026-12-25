import { useEffect, useState } from 'react';
import type { McpServerConfig } from '../../shared/types';
import { FEATURED_MCP_KEYS, mcpPresetsFor, type McpPreset } from '../../shared/presets';
import { api, cx, uid } from '../lib/api';
import { Icon } from '../lib/icons';
import { useStore } from '../store/useStore';
import { SculptedSwitch, SculptedTotem } from './Sculpted';

interface LiveStatus { id: string; status: string; tools: { name: string; description?: string }[]; error?: string }

function splitCommand(input: string): { command: string; args: string[] } {
  const parts: string[] = [];
  let cur = '';
  let quote: string | null = null;
  for (const ch of input.trim()) {
    if (quote) {
      if (ch === quote) quote = null;
      else cur += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (cur) { parts.push(cur); cur = ''; }
    } else {
      cur += ch;
    }
  }
  if (cur) parts.push(cur);
  if (!parts.length) throw new Error('Enter a command to run');
  return { command: parts[0], args: parts.slice(1) };
}

function serverFromJson(raw: any, nameHint?: string): McpServerConfig {
  if (!raw || typeof raw !== 'object') throw new Error('Each server must be an object');
  const name = String(raw.name || nameHint || 'MCP server');
  const url = raw.url ? String(raw.url) : undefined;
  const w = (v: unknown) => String(v ?? '').toLowerCase();
  const kind = w(raw.transport) || w(raw.type);
  const httpKinds = ['http', 'sse', 'streamable-http', 'streamablehttp', 'streamable_http'];
  const transport = httpKinds.includes(kind) || (url && !raw.command) ? 'http' : 'stdio';
  if (transport === 'http' && !url) throw new Error(`"${name}" needs a url`);
  if (transport === 'stdio' && !raw.command) throw new Error(`"${name}" needs a command`);
  return {
    id: uid('mcp'),
    name,
    transport,
    command: transport === 'stdio' ? String(raw.command) : undefined,
    args: transport === 'stdio' && Array.isArray(raw.args) ? raw.args.map(String) : undefined,
    env: raw.env && typeof raw.env === 'object' ? Object.fromEntries(Object.entries(raw.env).map(([k, v]) => [k, String(v)])) : undefined,
    url: transport === 'http' ? url : undefined,
    headers: raw.headers && typeof raw.headers === 'object' ? Object.fromEntries(Object.entries(raw.headers).map(([k, v]) => [k, String(v)])) : undefined,
    enabled: raw.enabled !== false,
    autoStart: raw.autoStart === true,
    description: raw.description ? String(raw.description) : undefined,
    logo: raw.logo ? String(raw.logo) : undefined,
    createdAt: Date.now(),
  };
}

function parseImport(text: string): McpServerConfig[] {
  let data: any;
  try { data = JSON.parse(text); } catch (err) { throw new Error(`Invalid JSON: ${(err as Error).message}`); }
  const source = data?.mcpServers ?? data;
  if (Array.isArray(source)) return source.map((s) => serverFromJson(s));
  if (source && typeof source === 'object') {
    if (source.command || source.url) return [serverFromJson(source)];
    return Object.entries(source).map(([name, cfg]) => serverFromJson(cfg, name));
  }
  throw new Error('Expected an mcpServers object, an array, or a single server');
}

function parseKeyValues(text: string): Record<string, string> | undefined {
  const rows = text.split('\n').map((l) => l.trim()).filter(Boolean);
  if (!rows.length) return undefined;
  return Object.fromEntries(rows.map((line) => {
    const i = line.indexOf('=');
    if (i < 1) throw new Error(`Expected KEY=value, got "${line}"`);
    return [line.slice(0, i).trim(), line.slice(i + 1).trim()];
  }));
}

export function McpPanel() {
  const settings = useStore((s) => s.settings);
  const reload = useStore((s) => s.reloadSettings);
  const pushToast = useStore((s) => s.pushToast);
  const logos = useStore((s) => s.logos);
  const resolveLogo = useStore((s) => s.resolveLogo);
  const [live, setLive] = useState<Record<string, LiveStatus>>({});
  const [editing, setEditing] = useState<McpServerConfig | null>(null);
  const [adding, setAdding] = useState(false);
  const [quick, setQuick] = useState('');
  const [importOpen, setImportOpen] = useState(false);
  const servers = settings?.mcpServers ?? [];

  useEffect(() => {
    for (const srv of settings?.mcpServers ?? []) {
      void resolveLogo(`mcp:${srv.id}`, srv.name, srv.logo || srv.url || srv.name);
    }
  }, [settings?.mcpServers, resolveLogo]);

  useEffect(() => {
    void api.mcp.list().then((list) => {
      const next: Record<string, LiveStatus> = {};
      for (const l of list) next[l.id] = l as LiveStatus;
      setLive(next);
    }).catch(() => null);
    return api.mcp.onStatus((ev) => {
      setLive((prev) => ({
        ...prev,
        [ev.serverId]: { id: ev.serverId, status: ev.status, tools: ev.tools ?? prev[ev.serverId]?.tools ?? [], error: ev.error },
      }));
    });
  }, []);

  async function saveServers(next: McpServerConfig[]) {
    await api.settings.update({ mcpServers: next });
    await reload();
  }

  async function connectServer(srv: McpServerConfig) {
    setLive((p) => ({ ...p, [srv.id]: { id: srv.id, status: 'connecting', tools: [] } }));
    try {
      const tools = await api.mcp.connect(srv.id);
      setLive((p) => ({ ...p, [srv.id]: { id: srv.id, status: 'ready', tools } }));
      pushToast({ variant: 'success', title: srv.name, message: `Connected · ${tools.length} tools` });
      return true;
    } catch (err) {
      setLive((p) => ({ ...p, [srv.id]: { id: srv.id, status: 'error', tools: [], error: (err as Error).message } }));
      pushToast({ variant: 'error', title: `${srv.name} failed`, message: (err as Error).message });
      return false;
    }
  }

  /** Presets are one click: create the config, persist it, then connect. */
  async function addPreset(preset: McpPreset) {
    const existing = servers.find((s) => s.name === preset.name);
    if (existing) {
      pushToast({ variant: 'info', title: 'Already added', message: `Connecting ${preset.name}.` });
      void connectServer(existing);
      return;
    }
    const srv: McpServerConfig = {
      id: uid('mcp'),
      name: preset.name,
      transport: (preset.transport as McpServerConfig['transport']) || 'stdio',
      command: preset.command,
      args: preset.args,
      env: preset.env,
      url: preset.url,
      headers: preset.headers,
      enabled: true,
      autoStart: preset.autoStart ?? false,
      description: preset.description,
      logo: preset.logo,
      createdAt: Date.now(),
    };
    await saveServers([...servers, srv]);
    pushToast({
      variant: 'success',
      title: `${preset.name} added`,
      message: preset.setup ? preset.setup : 'Connecting…',
    });
    void connectServer(srv);
  }

  async function connectAll() {
    const idle = servers.filter((s) => s.enabled !== false && (live[s.id]?.status || 'idle') !== 'ready');
    if (!idle.length) {
      pushToast({ variant: 'info', title: 'Nothing to connect', message: 'Every enabled server is already connected.' });
      return;
    }
    for (const srv of idle) await connectServer(srv);
  }

  const platformPresets = mcpPresetsFor(api.platform);
  const featured = platformPresets.filter((preset) => FEATURED_MCP_KEYS.includes(preset.key));
  const library = platformPresets.filter((preset) => !FEATURED_MCP_KEYS.includes(preset.key));

  function quickSetup() {
    const input = quick.trim();
    if (!input) return;
    try {
      if (input.startsWith('{') || input.startsWith('[')) {
        setImportOpen(true);
        return;
      }
      if (/^https?:\/\//i.test(input)) {
        setEditing({
          id: uid('mcp'), name: new URL(input).hostname.replace(/^www\./, ''), transport: 'http', url: input,
          enabled: true, autoStart: false, createdAt: Date.now(),
        });
      } else {
        const { command, args } = splitCommand(input);
        const base = args.find((a) => !a.startsWith('-')) || command;
        const name = base.split('/').pop()?.replace(/^server-/, '') || 'MCP server';
        setEditing({
          id: uid('mcp'), name, transport: 'stdio', command, args,
          enabled: true, autoStart: false, createdAt: Date.now(),
        });
      }
      setAdding(true);
      setQuick('');
    } catch (err) {
      pushToast({ variant: 'error', title: 'Could not read that', message: (err as Error).message });
    }
  }

  return (
    <div>
      <div className="settings-section">
        <div className="settings-section-head">
          <div>
            <div className="settings-section-title">MCP servers</div>
            <div className="settings-section-sub">Model Context Protocol over stdio or streamable HTTP. Tools appear to every model automatically.</div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            {servers.length > 0 && <button className="btn btn-ghost" onClick={() => void connectAll()}><Icon name="refresh" size={13} /> Connect all</button>}
            <button className="btn btn-primary" onClick={() => setAdding(true)}><Icon name="plus" size={13} /> Add server</button>
          </div>
        </div>
        <div className="settings-section-body">
          <div className="mcp-quick">
            <Icon name="plug" size={13} />
            <input
              className="input"
              value={quick}
              onChange={(e) => setQuick(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') quickSetup(); }}
              placeholder="Paste a server URL, a shell command, or MCP JSON…"
            />
            <button className="btn btn-ghost" onClick={quickSetup} disabled={!quick.trim()}>Set up</button>
            <button className="btn btn-ghost" onClick={() => setImportOpen(true)}><Icon name="download" size={12} /> Import</button>
          </div>
          {servers.length === 0 && (
            <div className="empty-box mcp-empty">
              <SculptedTotem size={104} label="Ambient MCP sculpture" />
              <div className="eb-title">No connections yet</div>
              <div className="eb-desc">Paste a command or URL above, import a config, or start from a preset below. Every tool a server exposes becomes available to every model.</div>
            </div>
          )}
          <div className="provider-list">
            {servers.map((srv) => {
              const status = live[srv.id]?.status || 'idle';
              const tools = live[srv.id]?.tools ?? [];
              return (
                <div key={srv.id} className="mcp-card">
                  <div className="mcp-head">
                    <div className="mcp-logo">
                      {logos[`mcp:${srv.id}`] ? <img src={logos[`mcp:${srv.id}`]} alt="" /> : <Icon name="plug" size={12} />}
                    </div>
                    <span className={cx('mcp-status-dot', status === 'ready' && 'on', status === 'error' && 'err', status === 'connecting' && 'busy')} />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div className="mcp-name">{srv.name}<span className="tag">{srv.transport}</span></div>
                      <div className="mcp-meta">
                        {srv.transport === 'stdio' ? `${srv.command} ${(srv.args || []).join(' ')}` : srv.url}
                        {live[srv.id]?.error ? ` · ${live[srv.id].error}` : ''}
                      </div>
                    </div>
                    <div className="provider-side">
                      <span className="provider-count">{tools.length || srv.toolCount || 0} tools</span>
                      {status === 'ready'
                        ? <button className="btn btn-ghost" onClick={async () => {
                            await api.mcp.disconnect(srv.id);
                            setLive((p) => ({ ...p, [srv.id]: { ...(p[srv.id] || { id: srv.id, tools: [] }), status: 'idle', tools: [] } }));
                          }}>Disconnect</button>
                        : <button className="btn btn-ghost" disabled={status === 'connecting'} onClick={() => void connectServer(srv)}>{status === 'connecting' ? 'Connecting…' : 'Connect'}</button>}
                      <button className="btn btn-ghost" onClick={() => setEditing(srv)}>Edit</button>
                      <SculptedSwitch
                        checked={srv.enabled}
                        label={`Enable ${srv.name}`}
                        onChange={async (next) => {
                          await saveServers(servers.map((s) => s.id === srv.id ? { ...s, enabled: next } : s));
                        }}
                      />
                    </div>
                  </div>
                  {tools.length > 0 && (
                    <div className="mcp-tools-preview">
                      {tools.slice(0, 10).map((t) => <span key={t.name} className="tag">{t.name}</span>)}
                      {tools.length > 10 && <span className="tag">+{tools.length - 10}</span>}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div className="settings-section">
        <div className="settings-section-head">
          <div>
            <div className="settings-section-title">Design &amp; game studios</div>
            <div className="settings-section-sub">Roblox Studio and Figma, wired up in one click. Each card lists what to switch on first.</div>
          </div>
        </div>
        <div className="settings-section-body">
          <div className="mcp-featured">
            {featured.map((preset) => {
              const added = servers.find((s) => s.name === preset.name);
              const status = added ? live[added.id]?.status || 'idle' : 'idle';
              return (
                <div key={preset.key} className="mcp-feature-card">
                  <div className="mcp-feature-head">
                    <div className={cx('mcp-feature-icon', status === 'ready' && 'on', status === 'error' && 'err')}>
                      <Icon name={preset.key.startsWith('figma') ? 'layers' : 'terminal'} size={13} />
                    </div>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div className="mcp-feature-title">
                        {preset.name}
                        {status === 'ready' && <span className="tag" style={{ color: 'var(--sage-lt)' }}>connected</span>}
                      </div>
                      <div className="mcp-feature-sub">{preset.description}</div>
                    </div>
                  </div>
                  {preset.setup && (
                    <div className="mcp-feature-setup">
                      <Icon name="info" size={11} />
                      <span>{preset.setup}</span>
                    </div>
                  )}
                  {added && live[added.id]?.error && <div className="mcp-error">{live[added.id].error}</div>}
                  <div className="mcp-feature-actions">
                    {preset.docs && (
                      <button className="btn btn-ghost btn-mini" onClick={() => void api.app.openExternal(preset.docs!)}>
                        <Icon name="external" size={11} /> Setup guide
                      </button>
                    )}
                    <div style={{ flex: 1 }} />
                    <button
                      className={cx('btn', status === 'ready' ? 'btn-ghost' : 'btn-primary', 'btn-mini')}
                      disabled={status === 'connecting'}
                      onClick={() => void addPreset(preset)}
                    >
                      {status === 'connecting' ? 'Connecting…' : status === 'ready' ? 'Reconnect' : added ? 'Connect' : 'Add & connect'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div className="settings-section">
        <div className="settings-section-head">
          <div>
            <div className="settings-section-title">More presets</div>
            <div className="settings-section-sub">One click to add and connect a known server. You can edit commands afterwards.</div>
          </div>
        </div>
        <div className="settings-section-body">
          <div className="settings-grid-3">
            {library.map((preset) => (
              <button key={preset.key} className="tool-tile" style={{ textAlign: 'left' }} onClick={() => void addPreset(preset)}>
                <div className="tool-tile-name">{preset.name}</div>
                <div className="tool-tile-desc">{preset.description}</div>
              </button>
            ))}
          </div>
        </div>
      </div>

      {(adding || editing) && (
        <McpEditor
          server={editing ?? undefined}
          isNew={adding}
          onClose={() => { setAdding(false); setEditing(null); }}
          onSave={async (srv, connect) => {
            const exists = servers.some((s) => s.id === srv.id);
            await saveServers(exists ? servers.map((s) => (s.id === srv.id ? srv : s)) : [...servers, srv]);
            setAdding(false);
            setEditing(null);
            pushToast({ variant: 'success', title: 'Saved', message: srv.name });
            if (connect) void connectServer(srv);
          }}
          onDelete={async (id) => {
            await saveServers(servers.filter((s) => s.id !== id));
            setEditing(null);
          }}
        />
      )}

      {importOpen && <ImportModal initialText={quick.startsWith('{') || quick.startsWith('[') ? quick : ''} onClose={() => { setImportOpen(false); setQuick(''); }} onImport={async (list) => {
        const existingNames = new Set(servers.map((s) => s.name));
        const fresh = list.filter((s) => !existingNames.has(s.name));
        await saveServers([...servers, ...fresh]);
        setImportOpen(false);
        setQuick('');
        pushToast({ variant: 'success', title: 'Imported', message: `${fresh.length} server${fresh.length === 1 ? '' : 's'} added${list.length !== fresh.length ? `, ${list.length - fresh.length} duplicate skipped` : ''}.` });
      }} />}
    </div>
  );
}

function ImportModal({ initialText = '', onClose, onImport }: { initialText?: string; onClose: () => void; onImport: (list: McpServerConfig[]) => Promise<void> }) {
  const [text, setText] = useState(initialText);
  const [error, setError] = useState('');
  return (
    <div className="modal-scrim" onClick={onClose}>
      <div className="modal" style={{ maxWidth: 600 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div className="modal-title">Import MCP config</div>
          <button className="btn-icon" onClick={onClose}><Icon name="x" size={13} /></button>
        </div>
        <div className="modal-body">
          <label className="field">
            <span>Paste an mcpServers object, an array, or a single server</span>
            <textarea className="textarea" rows={10} value={text} onChange={(e) => { setText(e.target.value); setError(''); }}
              placeholder={'{\n  "mcpServers": {\n    "filesystem": {\n      "command": "npx",\n      "args": ["-y", "@modelcontextprotocol/server-filesystem", "."]\n    }\n  }\n}'} />
          </label>
          {error && <div className="mcp-error">{error}</div>}
        </div>
        <div className="modal-foot">
          <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={!text.trim()} onClick={async () => {
            try {
              const list = parseImport(text);
              if (!list.length) throw new Error('No servers found');
              await onImport(list);
            } catch (err) {
              setError((err as Error).message);
            }
          }}>Import</button>
        </div>
      </div>
    </div>
  );
}

function McpEditor({ server, isNew = false, onClose, onSave, onDelete }: {
  server?: McpServerConfig;
  isNew?: boolean;
  onClose: () => void;
  onSave: (srv: McpServerConfig, connect: boolean) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}) {
  const [name, setName] = useState(server?.name ?? '');
  const [transport, setTransport] = useState<McpServerConfig['transport']>(server?.transport ?? 'stdio');
  const [command, setCommand] = useState(server?.command ?? 'npx');
  const [args, setArgs] = useState((server?.args || ['-y', '@modelcontextprotocol/server-filesystem', '.']).join(' '));
  const [url, setUrl] = useState(server?.url ?? '');
  const [env, setEnv] = useState(server?.env ? Object.entries(server.env).map(([k, v]) => `${k}=${v}`).join('\n') : '');
  const [headers, setHeaders] = useState(server?.headers ? Object.entries(server.headers).map(([k, v]) => `${k}=${v}`).join('\n') : '');
  const [autoStart, setAutoStart] = useState(server?.autoStart ?? false);
  const [description, setDescription] = useState(server?.description ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const build = (): McpServerConfig => {
    if (!name.trim()) throw new Error('Give the server a name');
    if (transport === 'stdio' && !command.trim()) throw new Error('Command is required');
    if (transport === 'http' && !url.trim()) throw new Error('Server URL is required');
    const splitArgs = args.trim() ? splitCommand(args).args : [];
    return {
      id: server?.id ?? uid('mcp'),
      name: name.trim(),
      transport,
      command: transport === 'stdio' ? command.trim() : undefined,
      args: transport === 'stdio' ? splitArgs : undefined,
      env: transport === 'stdio' ? parseKeyValues(env) : undefined,
      url: transport === 'http' ? url.trim() : undefined,
      headers: transport === 'http' ? parseKeyValues(headers) : undefined,
      enabled: server?.enabled ?? true,
      autoStart,
      description: description.trim() || undefined,
      logo: server?.logo,
      createdAt: server?.createdAt ?? Date.now(),
    };
  };

  const submit = async (connect: boolean) => {
    setError('');
    setBusy(true);
    try {
      await onSave(build(), connect);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="modal-scrim" onClick={onClose}>
      <div className="modal" style={{ maxWidth: 580 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div className="modal-title">{server && !isNew ? 'Edit MCP server' : 'Add MCP server'}</div>
          <button className="btn-icon" onClick={onClose}><Icon name="x" size={13} /></button>
        </div>
        <div className="modal-body">
          <label className="field">
            <span>Name</span>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="filesystem" />
          </label>
          <label className="field">
            <span>Description <em className="field-hint">optional, shown in the server list</em></span>
            <input className="input" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Read and write project files" />
          </label>
          <label className="field">
            <span>Transport</span>
            <select className="input" value={transport} onChange={(e) => setTransport(e.target.value as McpServerConfig['transport'])}>
              <option value="stdio">stdio (local command)</option>
              <option value="http">streamable HTTP</option>
            </select>
          </label>
          {transport === 'stdio' ? (
            <>
              <label className="field">
                <span>Command</span>
                <input className="input" value={command} onChange={(e) => setCommand(e.target.value)} placeholder="npx" />
              </label>
              <label className="field">
                <span>Arguments</span>
                <input className="input" value={args} onChange={(e) => setArgs(e.target.value)} placeholder="-y @modelcontextprotocol/server-filesystem ." />
              </label>
              <label className="field">
                <span>Environment <em className="field-hint">KEY=value per line</em></span>
                <textarea className="textarea" rows={3} value={env} onChange={(e) => setEnv(e.target.value)} placeholder="GITHUB_TOKEN=ghp_…" />
              </label>
            </>
          ) : (
            <>
              <label className="field">
                <span>Server URL</span>
                <input className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://mcp.example.com/mcp" />
              </label>
              <label className="field">
                <span>Headers <em className="field-hint">KEY=value per line, for auth</em></span>
                <textarea className="textarea" rows={3} value={headers} onChange={(e) => setHeaders(e.target.value)} placeholder="Authorization=Bearer …" />
              </label>
            </>
          )}
          <div className="settings-row" style={{ border: 0, padding: 0 }}>
            <div className="settings-row-info">
              <div className="settings-row-title">Start on launch</div>
              <div className="settings-row-desc">Connect automatically when AGwargon boots.</div>
            </div>
            <div className="settings-row-ctl">
              <SculptedSwitch checked={autoStart} label="Start automatically" onChange={(next) => setAutoStart(next)} />
            </div>
          </div>
          {error && <div className="mcp-error">{error}</div>}
        </div>
        <div className="modal-foot">
          {server && !isNew && <button className="btn btn-danger" onClick={() => void onDelete(server.id)}>Delete</button>}
          <div style={{ flex: 1 }} />
          <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn btn-ghost" disabled={busy || !name.trim()} onClick={() => void submit(false)}>Save</button>
          <button className="btn btn-primary" disabled={busy || !name.trim() || (transport === 'stdio' ? !command.trim() : !url.trim())}
            onClick={() => void submit(true)}>{busy ? 'Saving…' : 'Save & connect'}</button>
        </div>
      </div>
    </div>
  );
}
