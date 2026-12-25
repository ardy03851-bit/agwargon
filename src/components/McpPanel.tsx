import { useEffect, useState } from 'react';
import type { McpServerConfig } from '../../shared/types';
import { MCP_PRESETS } from '../../shared/presets';
import { api, cx, uid } from '../lib/api';
import { Icon } from '../lib/icons';
import { useStore } from '../store/useStore';
import { SculptedSwitch } from './Sculpted';

interface LiveStatus { id: string; status: string; tools: { name: string; description?: string }[]; error?: string }

export function McpPanel() {
  const settings = useStore((s) => s.settings);
  const reload = useStore((s) => s.reloadSettings);
  const pushToast = useStore((s) => s.pushToast);
  const [live, setLive] = useState<Record<string, LiveStatus>>({});
  const [editing, setEditing] = useState<McpServerConfig | null>(null);
  const [adding, setAdding] = useState(false);
  const servers = settings?.mcpServers ?? [];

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

  return (
    <div>
      <div className="settings-section">
        <div className="settings-section-head">
          <div>
            <div className="settings-section-title">MCP servers</div>
            <div className="settings-section-sub">Model Context Protocol over stdio or streamable HTTP. Tools appear to every model automatically.</div>
          </div>
          <button className="btn btn-primary" onClick={() => setAdding(true)}><Icon name="plus" size={13} /> Add server</button>
        </div>
        <div className="settings-section-body">
          {servers.length === 0 && <div className="empty-box">No MCP servers configured. Add one from a preset or point AGwargon at any command.</div>}
          <div className="provider-list">
            {servers.map((srv) => {
              const status = live[srv.id]?.status || (srv.enabled ? 'idle' : 'idle');
              const tools = live[srv.id]?.tools ?? [];
              return (
                <div key={srv.id} className="mcp-card">
                  <div className="mcp-head">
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
                        : <button className="btn btn-ghost" onClick={async () => {
                            setLive((p) => ({ ...p, [srv.id]: { id: srv.id, status: 'connecting', tools: [] } }));
                            try {
                              const tools2 = await api.mcp.connect(srv.id);
                              setLive((p) => ({ ...p, [srv.id]: { id: srv.id, status: 'ready', tools: tools2 } }));
                              pushToast({ variant: 'success', title: srv.name, message: `Connected · ${tools2.length} tools` });
                            } catch (err) {
                              setLive((p) => ({ ...p, [srv.id]: { id: srv.id, status: 'error', tools: [], error: (err as Error).message } }));
                              pushToast({ variant: 'error', title: 'MCP connection failed', message: (err as Error).message });
                            }
                          }}>Connect</button>}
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
            <div className="settings-section-title">Quick presets</div>
            <div className="settings-section-sub">One click to add a known server. You can edit commands afterwards.</div>
          </div>
        </div>
        <div className="settings-section-body">
          <div className="settings-grid-3">
            {MCP_PRESETS.map((preset) => (
              <button key={preset.key} className="tool-tile" style={{ textAlign: 'left' }} onClick={async () => {
                const exists = servers.some((s) => s.name === preset.name);
                if (exists) { pushToast({ variant: 'info', title: 'Already added', message: `${preset.name} is in your list.` }); return; }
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
                  createdAt: Date.now(),
                };
                await saveServers([...servers, srv]);
                pushToast({ variant: 'success', title: 'Server added', message: preset.name });
              }}>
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
          onClose={() => { setAdding(false); setEditing(null); }}
          onSave={async (srv) => {
            const exists = servers.some((s) => s.id === srv.id);
            await saveServers(exists ? servers.map((s) => (s.id === srv.id ? srv : s)) : [...servers, srv]);
            setAdding(false);
            setEditing(null);
            pushToast({ variant: 'success', title: 'Saved', message: `${srv.name} updated.` });
          }}
          onDelete={async (id) => {
            await saveServers(servers.filter((s) => s.id !== id));
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}

function McpEditor({ server, onClose, onSave, onDelete }: {
  server?: McpServerConfig;
  onClose: () => void;
  onSave: (srv: McpServerConfig) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}) {
  const [name, setName] = useState(server?.name ?? '');
  const [transport, setTransport] = useState<McpServerConfig['transport']>(server?.transport ?? 'stdio');
  const [command, setCommand] = useState(server?.command ?? 'npx');
  const [args, setArgs] = useState((server?.args || ['-y', '@modelcontextprotocol/server-filesystem', '.']).join(' '));
  const [url, setUrl] = useState(server?.url ?? '');
  const [env, setEnv] = useState(server?.env ? Object.entries(server.env).map(([k, v]) => `${k}=${v}`).join('\n') : '');
  const [autoStart, setAutoStart] = useState(server?.autoStart ?? false);

  return (
    <div className="modal-scrim" onClick={onClose}>
      <div className="modal" style={{ maxWidth: 560 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div className="modal-title">{server ? 'Edit MCP server' : 'Add MCP server'}</div>
          <button className="btn-icon" onClick={onClose}><Icon name="x" size={13} /></button>
        </div>
        <div className="modal-body">
          <label className="field">
            <span>Name</span>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="filesystem" />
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
                <span>Environment (KEY=value per line)</span>
                <textarea className="textarea" rows={3} value={env} onChange={(e) => setEnv(e.target.value)} />
              </label>
            </>
          ) : (
            <label className="field">
              <span>Server URL</span>
              <input className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://mcp.example.com/sse" />
            </label>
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
        </div>
        <div className="modal-foot">
          {server && <button className="btn btn-danger" onClick={() => void onDelete(server.id)}>Delete</button>}
          <div style={{ flex: 1 }} />
          <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={!name.trim() || (transport === 'stdio' ? !command.trim() : !url.trim())}
            onClick={() => void onSave({
              id: server?.id ?? uid('mcp'),
              name: name.trim(),
              transport,
              command: transport === 'stdio' ? command.trim() : undefined,
              args: transport === 'stdio' ? args.split(/\s+/).filter(Boolean) : undefined,
              env: env.trim() ? Object.fromEntries(env.split('\n').filter(Boolean).map((line) => {
                const i = line.indexOf('=');
                return [line.slice(0, i).trim(), line.slice(i + 1).trim()];
              })) : undefined,
              url: transport === 'http' ? url.trim() : undefined,
              enabled: server?.enabled ?? true,
              autoStart,
              description: server?.description,
              createdAt: server?.createdAt ?? Date.now(),
            })}>Apply</button>
        </div>
      </div>
    </div>
  );
}
