import os from 'node:os';
import path from 'node:path';
import fsp from 'node:fs/promises';
import { defineTool, ensureDir, humanBytes, runProcess, windowsPowerShell, windowsSystemExe } from './types';

const S = (props: Record<string, any>, required: string[] = []) => ({
  type: 'object' as const, properties: props, required, additionalProperties: false,
});
const pStr = (description: string, extra: Record<string, any> = {}) => ({ type: 'string', description, ...extra });
const pNum = (description: string) => ({ type: 'number', description });
const pBool = (description: string) => ({ type: 'boolean', description });

async function electron(): Promise<any> {
  try { return await import('electron'); } catch { return null; }
}

function bytes(n: number) { return n; }

export const systemTools = [
  defineTool({
    name: 'system_info', category: 'System', risk: 'safe', core: true,
    description: 'Report the machine: OS, architecture, CPU, memory, uptime, hostname, user and Node version.',
    params: S({}),
    async run() {
      const cpus = os.cpus();
      return {
        platform: process.platform, release: os.release(), arch: os.arch(),
        hostname: os.hostname(), user: os.userInfo().username, home: os.homedir(),
        cpu: { model: cpus[0]?.model?.trim(), cores: cpus.length, speedMHz: cpus[0]?.speed },
        memory: { total: os.totalmem(), totalHuman: humanBytes(os.totalmem()), free: os.freemem(), freeHuman: humanBytes(os.freemem()) },
        uptimeHours: +(os.uptime() / 3600).toFixed(2),
        node: process.version, versions: { electron: process.versions.electron, chrome: process.versions.chrome },
        tmpdir: os.tmpdir(),
      };
    },
  }),
  defineTool({
    name: 'system_metrics', category: 'System', risk: 'safe',
    description: 'Sample live CPU load, memory pressure and load averages.',
    params: S({}),
    async run() {
      const t0 = os.cpus().map((c) => ({ idle: c.times.idle, total: Object.values(c.times).reduce((a, b) => a + b, 0) }));
      await new Promise((r) => setTimeout(r, 350));
      const t1 = os.cpus().map((c) => ({ idle: c.times.idle, total: Object.values(c.times).reduce((a, b) => a + b, 0) }));
      let idleDelta = 0;
      let totalDelta = 0;
      for (let i = 0; i < t0.length; i++) {
        idleDelta += t1[i].idle - t0[i].idle;
        totalDelta += t1[i].total - t0[i].total;
      }
      const usedPct = totalDelta > 0 ? ((1 - idleDelta / totalDelta) * 100).toFixed(1) : '0';
      return {
        cpuLoadPercent: Number(usedPct),
        loadAvg: os.loadavg().map((n) => +n.toFixed(2)),
        memoryUsedPercent: +(((os.totalmem() - os.freemem()) / os.totalmem()) * 100).toFixed(1),
        freeMemory: humanBytes(os.freemem()),
        uptimeHours: +(os.uptime() / 3600).toFixed(2),
      };
    },
  }),
  defineTool({
    name: 'system_processes', category: 'System', risk: 'safe',
    description: 'List running processes with PID, memory and CPU, sorted by memory. Filter by name substring.',
    params: S({ filter: pStr('Name substring'), limit: pNum('Max rows, default 25') }),
    async run(a) {
      const limit = Number(a.limit) || 25;
      if (process.platform === 'win32') {
        const res = await runProcess(windowsPowerShell(), ['-NoProfile', '-Command',
          `Get-Process | Sort-Object -Descending WS | Select-Object -First ${limit * 3} Id,ProcessName,@{n='MB';e={[math]::Round($_.WS/1MB,1)}},CPU | ConvertTo-Json -Compress`]);
        let rows: any[] = [];
        try { rows = JSON.parse(res.stdout.replace(/^\uFEFF/, '')); } catch { rows = []; }
        if (!Array.isArray(rows)) rows = rows ? [rows] : [];
        if (rows.length) {
          const filtered = (a.filter ? rows.filter((r) => String(r.ProcessName).toLowerCase().includes(String(a.filter).toLowerCase())) : rows).slice(0, limit);
          return { platform: 'win32', source: 'powershell', count: filtered.length, processes: filtered.map((r) => ({ pid: r.Id, name: r.ProcessName, memoryMB: r.MB, cpu: r.CPU })) };
        }
        // If PowerShell is unavailable or its JSON is unreadable, tasklist is a
        // native fallback. Never report zero processes when the query failed.
        const fallback = await runProcess(windowsSystemExe('tasklist.exe'), ['/FO', 'CSV', '/NH']);
        if (!fallback.spawnError && fallback.code === 0) {
          const parsed = fallback.stdout.split(/\r?\n/).map((line) => {
            const match = line.match(/^\"([^\"]+)\",\"(\d+)\"/);
            return match ? { pid: Number(match[2]), name: match[1] } : null;
          }).filter(Boolean) as { pid: number; name: string }[];
          const filtered = parsed.filter((row) => !a.filter || row.name.toLowerCase().includes(String(a.filter).toLowerCase())).slice(0, limit);
          return { platform: 'win32', source: 'tasklist', count: filtered.length, processes: filtered };
        }
        throw new Error(`Could not list processes. ${res.spawnError ? res.stderr : res.stderr || 'PowerShell returned no data.'}`);
      }
      const res = await runProcess('ps', ['-eo', 'pid,comm,pcpu,rss', '--sort=-rss']);
      const lines = res.stdout.trim().split('\n').slice(1);
      const rows = lines.map((l) => {
        const [pid, name, cpu, rss] = l.trim().split(/\s+/);
        return { pid: Number(pid), name: path.basename(name || ''), cpu: Number(cpu), memoryMB: +(Number(rss) / 1024).toFixed(1) };
      }).filter((r) => !a.filter || r.name.toLowerCase().includes(String(a.filter).toLowerCase()));
      return { platform: process.platform, count: Math.min(rows.length, limit), processes: rows.slice(0, limit) };
    },
  }),
  defineTool({
    name: 'system_kill_process', category: 'System', risk: 'danger',
    description: 'Terminate a process by PID. Use with care; protected system processes will refuse.',
    params: S({ pid: pNum('Process id'), force: pBool('Force kill') }, ['pid']),
    async run(a) {
      const pid = Number(a.pid);
      if (!Number.isInteger(pid) || pid <= 0) throw new Error('Invalid PID');
      if (pid === process.pid) throw new Error('Refusing to kill the AGwargon process itself');
      if (process.platform === 'win32') {
        const res = await runProcess('taskkill', ['/PID', String(pid), ...(a.force === false ? [] : ['/F'])]);
        if (res.code !== 0) throw new Error(res.stderr || 'taskkill failed');
      } else {
        try { process.kill(pid, a.force === false ? 'SIGTERM' : 'SIGKILL'); }
        catch (err: any) { throw new Error(`Could not kill ${pid}: ${err?.message || err}`); }
      }
      return { killed: pid, signal: a.force === false ? 'TERM' : 'KILL' };
    },
  }),
  defineTool({
    name: 'system_env', category: 'System', risk: 'safe',
    description: 'Read environment variables, optionally filtered by a substring. Secrets are masked unless reveal is true.',
    params: S({ filter: pStr('Name substring'), reveal: pBool('Return real values for sensitive names') }),
    async run(a) {
      const sensitive = /key|token|secret|pass|auth|credential/i;
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(process.env)) {
        if (a.filter && !k.toLowerCase().includes(String(a.filter).toLowerCase())) continue;
        out[k] = !a.reveal && sensitive.test(k) ? '••••••' : String(v ?? '');
      }
      return { count: Object.keys(out).length, vars: out };
    },
  }),
  defineTool({
    name: 'system_clipboard_read', category: 'System', risk: 'safe',
    description: 'Read the system clipboard text.',
    params: S({}),
    async run() {
      const e = await electron();
      if (!e?.clipboard) throw new Error('Clipboard is only available in the desktop app');
      const text = e.clipboard.readText();
      return { characters: text.length, text: text.slice(0, 20000) };
    },
  }),
  defineTool({
    name: 'system_clipboard_write', category: 'System', risk: 'write',
    description: 'Copy text to the system clipboard.',
    params: S({ text: pStr('Text to copy') }, ['text']),
    async run(a) {
      const e = await electron();
      if (!e?.clipboard) throw new Error('Clipboard is only available in the desktop app');
      e.clipboard.writeText(String(a.text));
      return { copied: String(a.text).length };
    },
  }),
  defineTool({
    name: 'system_screenshot', category: 'System', risk: 'write', core: true,
    description: 'Capture a screenshot of the whole screen and save it as PNG.',
    params: S({ path: pStr('Output .png path'), display: pNum('Display index, default 0') }, ['path']),
    async run(a, ctx) {
      const e = await electron();
      if (!e?.desktopCapturer) throw new Error('Screen capture is only available in the desktop app');
      const sources = await e.desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 2560, height: 1600 } });
      const index = Number(a.display) || 0;
      const source = sources[index] || sources[0];
      if (!source) throw new Error('No screen sources available');
      const image = source.thumbnail;
      const png = image.toPNG();
      const dest = ctx.resolvePath(a.path);
      await ensureDir(path.dirname(dest));
      await fsp.writeFile(dest, png);
      const size = image.getSize();
      return { path: dest, display: index, width: size.width, height: size.height, bytes: png.length, human: humanBytes(png.length) };
    },
  }),
  defineTool({
    name: 'system_open_path', category: 'System', risk: 'write',
    description: 'Open a file, folder or URL with the operating system default application.',
    params: S({ target: pStr('Path or URL to open') }, ['target']),
    async run(a, ctx) {
      const e = await electron();
      if (!e?.shell) throw new Error('Shell integration is only available in the desktop app');
      const raw = String(a.target);
      if (/^https?:\/\//i.test(raw) || raw.startsWith('mailto:')) {
        await e.shell.openExternal(raw);
        return { opened: raw, kind: 'url' };
      }
      const target = ctx.resolvePath(raw);
      const error = await e.shell.openPath(target);
      if (error) throw new Error(error);
      return { opened: target, kind: 'path' };
    },
  }),
  defineTool({
    name: 'system_reveal', category: 'System', risk: 'write',
    description: 'Reveal a file in the OS file manager (Explorer, Finder, Files).',
    params: S({ path: pStr('File to reveal') }, ['path']),
    async run(a, ctx) {
      const e = await electron();
      if (!e?.shell) throw new Error('Shell integration is only available in the desktop app');
      const target = ctx.resolvePath(a.path);
      e.shell.showItemInFolder(target);
      return { revealed: target };
    },
  }),
  defineTool({
    name: 'system_notify', category: 'System', risk: 'write',
    description: 'Send a desktop notification with an optional body.',
    params: S({ title: pStr('Notification title'), body: pStr('Body text'), silent: pBool('Suppress sound') }, ['title']),
    async run(a) {
      const e = await electron();
      if (!e?.Notification) throw new Error('Notifications are only available in the desktop app');
      if (!e.Notification.isSupported()) throw new Error('Notifications are not supported on this system');
      new e.Notification({ title: String(a.title), body: String(a.body || ''), silent: Boolean(a.silent) }).show();
      return { sent: true, title: a.title };
    },
  }),
  defineTool({
    name: 'system_network', category: 'System', risk: 'safe',
    description: 'List network interfaces with addresses, and report connectivity.',
    params: S({}),
    async run() {
      const nets = os.networkInterfaces();
      const out: any[] = [];
      for (const [name, addrs] of Object.entries(nets)) {
        for (const addr of addrs || []) {
          if (addr.family === 'IPv4') {
            out.push({ name, address: addr.address, netmask: addr.netmask, mac: addr.mac, internal: addr.internal });
          }
        }
      }
      return { hostname: os.hostname(), interfaces: out };
    },
  }),
  defineTool({
    name: 'system_battery', category: 'System', risk: 'safe',
    description: 'Report battery level and charging state where available.',
    params: S({}),
    async run() {
      const e = await electron();
      if (e?.powerMonitor?.getSystemIdleTime) { /* available in app */ }
      if (process.platform === 'win32') {
        const res = await runProcess(windowsPowerShell(), ['-NoProfile', '-Command',
          "(Get-CimInstance Win32_Battery | Select-Object EstimatedChargeRemaining,BatteryStatus | ConvertTo-Json -Compress)"]);
        try { return JSON.parse(res.stdout); } catch { return { available: false }; }
      }
      if (process.platform === 'linux') {
        const res = await runProcess('bash', ['-lc', 'cat /sys/class/power_supply/BAT*/capacity 2>/dev/null | head -1']);
        const pct = Number(res.stdout.trim());
        return Number.isFinite(pct) && res.stdout.trim() ? { available: true, percent: pct } : { available: false };
      }
      if (process.platform === 'darwin') {
        const res = await runProcess('pmset', ['-g', 'batt']);
        const m = res.stdout.match(/(\d+)%/);
        return m ? { available: true, percent: Number(m[1]) } : { available: false };
      }
      return { available: false };
    },
  }),
  defineTool({
    name: 'system_disk_usage', category: 'System', risk: 'safe',
    description: 'Report free and total disk space for a path.',
    params: S({ path: pStr('Path or drive, default home') }, []),
    async run(a) {
      const target = a.path ? String(a.path) : os.homedir();
      try {
        const st: any = await (fsp as any).statfs(target);
        const total = st.blocks * st.bsize;
        const free = st.bavail * st.bsize;
        return { path: target, total, totalHuman: humanBytes(total), free, freeHuman: humanBytes(free), usedPercent: +(((total - free) / total) * 100).toFixed(1) };
      } catch (err: any) {
        return { path: target, error: String(err?.message || err) };
      }
    },
  }),
  defineTool({
    name: 'system_uptime', category: 'System', risk: 'safe',
    description: 'Report system uptime and current local time details.',
    params: S({}),
    async run() {
      const now = new Date();
      return {
        uptimeSeconds: Math.round(os.uptime()),
        uptimeHuman: `${Math.floor(os.uptime() / 3600)}h ${Math.floor((os.uptime() % 3600) / 60)}m`,
        now: now.toISOString(), local: now.toString(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        offsetMinutes: -now.getTimezoneOffset(),
      };
    },
  }),
  defineTool({
    name: 'system_beep', category: 'System', risk: 'safe',
    description: 'Play the system alert sound.',
    params: S({}),
    async run() {
      const e = await electron();
      if (e?.shell?.beep) { e.shell.beep(); return { beeped: true }; }
      process.stdout.write('\u0007');
      return { beeped: true };
    },
  }),
  defineTool({
    name: 'system_installed_apps', category: 'System', risk: 'safe',
    description: 'List notable installed applications available on this machine (best effort per platform).',
    params: S({ filter: pStr('Name filter') }),
    async run(a) {
      const filter = String(a.filter || '').toLowerCase();
      let names: string[] = [];
      if (process.platform === 'win32') {
        const res = await runProcess(windowsPowerShell(), ['-NoProfile', '-Command',
          "Get-ItemProperty HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\* | Select-Object -ExpandProperty DisplayName"]);
        names = res.stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
      } else if (process.platform === 'darwin') {
        const res = await runProcess('bash', ['-lc', 'ls /Applications | sed "s/\\.app$//"']);
        names = res.stdout.split('\n').map((s) => s.trim()).filter(Boolean);
      } else {
        const res = await runProcess('bash', ['-lc', 'command -v xdg-open >/dev/null && ls /usr/share/applications 2>/dev/null | sed "s/\\.desktop$//"']);
        names = res.stdout.split('\n').map((s) => s.trim()).filter(Boolean);
      }
      const filtered = [...new Set(names)].filter((n) => !filter || n.toLowerCase().includes(filter));
      return { platform: process.platform, count: filtered.length, apps: filtered.slice(0, 150) };
    },
  }),
];

export const __bytes = bytes;
