import fsp from 'node:fs/promises';
import path from 'node:path';
import { defineTool, ensureDir, humanBytes } from './types';

const S = (props: Record<string, any>, required: string[] = []) => ({
  type: 'object' as const, properties: props, required, additionalProperties: false,
});
const pStr = (description: string, extra: Record<string, any> = {}) => ({ type: 'string', description, ...extra });
const pNum = (description: string) => ({ type: 'number', description });
const pBool = (description: string) => ({ type: 'boolean', description });

interface Session {
  id: string;
  win: any;
  kind: 'browser' | 'desktop';
  createdAt: number;
  lastUrl: string;
}

const sessions = new Map<string, Session>();
let counter = 0;

async function electron() {
  try {
    const mod: any = await import('electron');
    if (!mod?.BrowserWindow) throw new Error('BrowserWindow unavailable');
    return mod;
  } catch {
    throw new Error('Browser automation is only available inside the AGwargon desktop app.');
  }
}

function nextId(prefix: string) {
  counter += 1;
  return `${prefix}-${counter}`;
}

function requireSession(id?: string, kind?: 'browser' | 'desktop'): Session {
  const session = id ? sessions.get(String(id)) : [...sessions.values()].filter((s) => !kind || s.kind === kind).pop();
  if (!session || session.win.isDestroyed()) throw new Error(id ? `No live window with id ${id}` : 'No open window. Call browser_open first.');
  return session;
}

async function load(win: any, url: string, timeoutMs = 30000) {
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out loading ${url}`)), timeoutMs);
    const done = () => { clearTimeout(timer); resolve(); };
    win.webContents.once('did-finish-load', done);
    win.webContents.once('did-fail-load', (_e: any, code: number, desc: string) => {
      clearTimeout(timer);
      reject(new Error(`Failed to load ${url}: ${desc} (${code})`));
    });
    win.loadURL(url).catch((err: any) => { clearTimeout(timer); reject(err); });
  });
}

const DESKTOP_HTML = (name: string, accent: string) => `<!doctype html><html><head><meta charset="utf-8"><title>${name}</title>
<style>
:root{color-scheme:dark}
*{box-sizing:border-box}
body{margin:0;height:100vh;overflow:hidden;font-family:ui-sans-serif,system-ui,sans-serif;background:radial-gradient(120% 80% at 50% 0%,#0d1014 0%,#050607 70%);color:#cdd4e0;display:grid;place-items:center}
.wrap{text-align:center;padding:48px}
.orb{width:120px;height:120px;margin:0 auto 28px;border-radius:50%;background:radial-gradient(circle at 35% 30%,${accent}55,${accent}10 60%,transparent 72%);border:1px solid ${accent}33;box-shadow:0 0 80px -20px ${accent}66;animation:breathe 6s ease-in-out infinite}
h1{font-weight:500;letter-spacing:-.02em;font-size:26px;margin:0 0 10px;color:#f7f9fe}
p{margin:0;color:#747c8a;font-size:13px;line-height:1.7}
code{font-family:ui-monospace,monospace;color:${accent};font-size:12px}
@keyframes breathe{0%,100%{transform:scale(1);opacity:.85}50%{transform:scale(1.06);opacity:1}}
</style></head><body><div class="wrap"><div class="orb"></div><h1>${name}</h1>
<p>Virtual desktop session for the agent.<br/>Isolated cookies and storage. Navigate it with <code>browser_navigate</code>.</p></div></body></html>`;

export const browserTools = [
  defineTool({
    name: 'browser_open', category: 'Browser', risk: 'write', core: true,
    description: 'Open a real, isolated browser window and navigate to a URL. Returns a session id used by the other browser_* tools. Set show:true to make it visible on screen.',
    params: S({
      url: pStr('URL to open'),
      show: pBool('Show the window on screen instead of running hidden'),
      width: pNum('Window width, default 1280'),
      height: pNum('Window height, default 860'),
      waitMs: pNum('Extra settle time in ms'),
    }, ['url']),
    async run(a) {
      const { BrowserWindow } = await electron();
      const id = nextId('tab');
      const win = new BrowserWindow({
        width: Number(a.width) || 1280,
        height: Number(a.height) || 860,
        show: Boolean(a.show),
        backgroundColor: '#090a0d',
        title: 'AGwargon Browser',
        autoHideMenuBar: true,
        webPreferences: { partition: `persist:agw-${id}`, contextIsolation: true, nodeIntegration: false, sandbox: true },
      });
      sessions.set(id, { id, win, kind: 'browser', createdAt: Date.now(), lastUrl: String(a.url) });
      win.on('closed', () => sessions.delete(id));
      const target = /^https?:\/\//i.test(String(a.url)) ? String(a.url) : `https://${a.url}`;
      await load(win, target);
      if (a.waitMs) await new Promise((r) => setTimeout(r, Number(a.waitMs)));
      return { id, url: win.webContents.getURL(), title: win.webContents.getTitle() };
    },
  }),
  defineTool({
    name: 'browser_navigate', category: 'Browser', risk: 'write',
    description: 'Navigate an existing browser session to a URL and return the new page title.',
    params: S({ id: pStr('Session id'), url: pStr('Target URL') }, ['url']),
    async run(a) {
      const session = requireSession(a.id, 'browser');
      const target = /^https?:\/\//i.test(String(a.url)) ? String(a.url) : `https://${a.url}`;
      await load(session.win, target);
      session.lastUrl = target;
      return { id: session.id, url: session.win.webContents.getURL(), title: session.win.webContents.getTitle() };
    },
  }),
  defineTool({
    name: 'browser_eval', category: 'Browser', risk: 'write', core: true,
    description: 'Evaluate JavaScript inside the page and return the result. Supports await/async. Use for reading data, clicking, filling forms.',
    params: S({ id: pStr('Session id (optional, defaults to most recent)'), script: pStr('JavaScript expression or statements with a return value') }, ['script']),
    async run(a) {
      const session = requireSession(a.id, 'browser');
      const result = await session.win.webContents.executeJavaScript(
        `(async () => { ${String(a.script)} })()`, true,
      );
      const text = typeof result === 'string' ? result : JSON.stringify(result);
      return { id: session.id, result: text && text.length > 20000 ? `${text.slice(0, 20000)}…` : result };
    },
  }),
  defineTool({
    name: 'browser_read', category: 'Browser', risk: 'safe', core: true,
    description: 'Read the visible text of a page, or of one CSS selector. Best way to read a page after navigation.',
    params: S({ id: pStr('Session id'), selector: pStr('CSS selector, default body'), maxChars: pNum('Cap, default 20000') }, []),
    async run(a) {
      const session = requireSession(a.id, 'browser');
      const result = await session.win.webContents.executeJavaScript(
        `(() => { const el = document.querySelector(${JSON.stringify(a.selector || 'body')}); if (!el) return null; const t = (el.innerText || el.textContent || '').replace(/\\n{3,}/g,'\\n\\n').trim(); return { title: document.title, url: location.href, text: t.slice(0, ${Number(a.maxChars) || 20000}) }; })()`, true,
      );
      if (!result) throw new Error(`Selector not found: ${a.selector}`);
      return { id: session.id, ...result };
    },
  }),
  defineTool({
    name: 'browser_html', category: 'Browser', risk: 'safe',
    description: 'Get the raw HTML of a page or selector, useful for precise extraction.',
    params: S({ id: pStr('Session id'), selector: pStr('CSS selector, default html'), maxChars: pNum('Cap, default 16000') }, []),
    async run(a) {
      const session = requireSession(a.id, 'browser');
      const html = await session.win.webContents.executeJavaScript(
        `(() => { const el = document.querySelector(${JSON.stringify(a.selector || 'html')}); return el ? el.outerHTML : null; })()`, true,
      );
      if (!html) throw new Error(`Selector not found: ${a.selector}`);
      return { id: session.id, length: String(html).length, html: String(html).slice(0, Number(a.maxChars) || 16000) };
    },
  }),
  defineTool({
    name: 'browser_click', category: 'Browser', risk: 'write',
    description: 'Click the first element matching a CSS selector, or by visible text.',
    params: S({ id: pStr('Session id'), selector: pStr('CSS selector'), text: pStr('Click the element whose visible text contains this') }, []),
    async run(a) {
      const session = requireSession(a.id, 'browser');
      const script = a.selector
        ? `(() => { const el = document.querySelector(${JSON.stringify(a.selector)}); if (!el) return { ok:false, reason:'selector not found' }; el.scrollIntoView({block:'center'}); el.click(); return { ok:true, tag: el.tagName, text:(el.innerText||'').slice(0,80) }; })()`
        : `(() => { const q = ${JSON.stringify(String(a.text || ''))}.toLowerCase(); const els=[...document.querySelectorAll('a,button,[role=button],input[type=submit],li')]; const el=els.find(e=>((e.innerText||e.value||'').toLowerCase().includes(q))); if(!el) return { ok:false, reason:'no match' }; el.scrollIntoView({block:'center'}); el.click(); return { ok:true, tag:el.tagName, text:(el.innerText||'').slice(0,80) }; })()`;
      const result = await session.win.webContents.executeJavaScript(script, true);
      return { id: session.id, ...result };
    },
  }),
  defineTool({
    name: 'browser_type', category: 'Browser', risk: 'write',
    description: 'Type text into an input or textarea and dispatch input/change events so frameworks notice.',
    params: S({ id: pStr('Session id'), selector: pStr('CSS selector for the field'), text: pStr('Text to enter'), submit: pBool('Press Enter after typing') }, ['selector', 'text']),
    async run(a) {
      const session = requireSession(a.id, 'browser');
      const result = await session.win.webContents.executeJavaScript(`(() => {
        const el = document.querySelector(${JSON.stringify(a.selector)});
        if (!el) return { ok: false, reason: 'selector not found' };
        el.focus();
        const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
        setter.call(el, ${JSON.stringify(String(a.text))});
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return { ok: true, value: el.value };
      })()`, true);
      if (a.submit && result?.ok) {
        await session.win.webContents.executeJavaScript(`(() => { const el = document.querySelector(${JSON.stringify(a.selector)}); el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})); el.form?.requestSubmit?.(); })()`, true);
        await new Promise((r) => setTimeout(r, 800));
      }
      return { id: session.id, ...result };
    },
  }),
  defineTool({
    name: 'browser_screenshot', category: 'Browser', risk: 'write', core: true,
    description: 'Capture a PNG screenshot of the page (or a selector) and save it to disk.',
    params: S({ id: pStr('Session id'), path: pStr('Output .png path'), fullPage: pBool('Capture the full scrollable page') }, ['path']),
    async run(a, ctx) {
      const session = requireSession(a.id, 'browser');
      const dest = ctx.resolvePath(a.path);
      let image;
      if (a.fullPage) {
        const size = await session.win.webContents.executeJavaScript('({w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight})', true);
        image = await session.win.webContents.capturePage({ x: 0, y: 0, width: Math.min(size.w, 4000), height: Math.min(size.h, 12000) });
      } else {
        image = await session.win.webContents.capturePage();
      }
      const png = image.toPNG();
      await ensureDir(path.dirname(dest));
      await fsp.writeFile(dest, png);
      const size = image.getSize();
      return { path: dest, width: size.width, height: size.height, bytes: png.length, human: humanBytes(png.length) };
    },
  }),
  defineTool({
    name: 'browser_wait_for', category: 'Browser', risk: 'safe',
    description: 'Wait until a CSS selector exists or visible text appears, with a timeout.',
    params: S({ id: pStr('Session id'), selector: pStr('CSS selector to appear'), text: pStr('Visible text to appear'), timeoutMs: pNum('Timeout, default 15000') }, []),
    async run(a) {
      const session = requireSession(a.id, 'browser');
      const timeout = Number(a.timeoutMs) || 15000;
      const cond = a.selector
        ? `!!document.querySelector(${JSON.stringify(a.selector)})`
        : `document.body && document.body.innerText.includes(${JSON.stringify(String(a.text || ''))})`;
      const started = Date.now();
      while (Date.now() - started < timeout) {
        const found = await session.win.webContents.executeJavaScript(cond, true).catch(() => false);
        if (found) return { id: session.id, found: true, waitedMs: Date.now() - started };
        await new Promise((r) => setTimeout(r, 350));
      }
      return { id: session.id, found: false, waitedMs: Date.now() - started };
    },
  }),
  defineTool({
    name: 'browser_pdf', category: 'Browser', risk: 'write',
    description: 'Print the current page to a PDF file.',
    params: S({ id: pStr('Session id'), path: pStr('Output .pdf') }, ['path']),
    async run(a, ctx) {
      const session = requireSession(a.id, 'browser');
      const dest = ctx.resolvePath(a.path);
      await ensureDir(path.dirname(dest));
      const data = await session.win.webContents.printToPDF({ printBackground: true, pageSize: 'A4' });
      await fsp.writeFile(dest, data);
      return { path: dest, bytes: data.length, human: humanBytes(data.length) };
    },
  }),
  defineTool({
    name: 'browser_list', category: 'Browser', risk: 'safe',
    description: 'List open browser and virtual-desktop sessions with their URLs and titles.',
    params: S({}),
    async run() {
      const out = [...sessions.values()].filter((s) => !s.win.isDestroyed()).map((s) => ({
        id: s.id, kind: s.kind, url: s.win.webContents.getURL(), title: s.win.webContents.getTitle(),
        visible: s.win.isVisible(), ageMs: Date.now() - s.createdAt,
      }));
      return { count: out.length, sessions: out };
    },
  }),
  defineTool({
    name: 'browser_close', category: 'Browser', risk: 'write',
    description: 'Close a browser session and free its window.',
    params: S({ id: pStr('Session id (optional, closes the most recent)') }),
    async run(a) {
      const session = requireSession(a.id);
      const id = session.id;
      session.win.destroy();
      sessions.delete(id);
      return { closed: id, remaining: sessions.size };
    },
  }),
  defineTool({
    name: 'browser_close_all', category: 'Browser', risk: 'write',
    description: 'Close every open browser and virtual-desktop session.',
    params: S({}),
    async run() {
      const count = sessions.size;
      for (const s of sessions.values()) { try { s.win.destroy(); } catch { /* ignore */ } }
      sessions.clear();
      return { closed: count };
    },
  }),

  /* ----------------------------- virtual desktops ---------------------------- */
  defineTool({
    name: 'desktop_virtual_create', category: 'Desktop', risk: 'write', core: true,
    description: 'Create an isolated virtual desktop on the device: its own browser window, cookies and storage, controllable by the agent. Optionally start at a URL, or open it visible.',
    params: S({ name: pStr('Desktop name'), startUrl: pStr('Optional URL to open'), show: pBool('Show the window'), accent: pStr('Accent colour, default #52b37d') }),
    async run(a) {
      const { BrowserWindow } = await electron();
      const id = nextId('desk');
      const name = String(a.name || `Desktop ${counter}`);
      const accent = /^#[0-9a-f]{6}$/i.test(String(a.accent || '')) ? String(a.accent) : '#52b37d';
      const win = new BrowserWindow({
        width: 1280, height: 860, show: Boolean(a.show), backgroundColor: '#050607', title: name,
        autoHideMenuBar: true,
        webPreferences: { partition: `persist:${id}`, contextIsolation: true, nodeIntegration: false, sandbox: true },
      });
      sessions.set(id, { id, win, kind: 'desktop', createdAt: Date.now(), lastUrl: '' });
      win.on('closed', () => sessions.delete(id));
      if (a.startUrl) {
        const target = /^https?:\/\//i.test(String(a.startUrl)) ? String(a.startUrl) : `https://${a.startUrl}`;
        await load(win, target);
        sessions.get(id)!.lastUrl = target;
      } else {
        await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(DESKTOP_HTML(name, accent))}`);
      }
      return { id, name, kind: 'desktop', url: win.webContents.getURL(), visible: win.isVisible() };
    },
  }),
  defineTool({
    name: 'desktop_virtual_show', category: 'Desktop', risk: 'write',
    description: 'Show or hide a virtual desktop window.',
    params: S({ id: pStr('Desktop id'), visible: pBool('True to show, false to hide') }, ['id']),
    async run(a) {
      const session = requireSession(a.id, 'desktop');
      if (a.visible === false) session.win.hide(); else { session.win.show(); session.win.focus(); }
      return { id: session.id, visible: session.win.isVisible() };
    },
  }),
  defineTool({
    name: 'desktop_virtual_close', category: 'Desktop', risk: 'write',
    description: 'Destroy a virtual desktop and its isolated session.',
    params: S({ id: pStr('Desktop id') }, ['id']),
    async run(a) {
      const session = requireSession(a.id, 'desktop');
      session.win.destroy();
      sessions.delete(session.id);
      return { closed: session.id };
    },
  }),
  defineTool({
    name: 'desktop_virtual_list', category: 'Desktop', risk: 'safe',
    description: 'List all virtual desktops the agent has created.',
    params: S({}),
    async run() {
      const desktops = [...sessions.values()].filter((s) => s.kind === 'desktop' && !s.win.isDestroyed()).map((s) => ({
        id: s.id, title: s.win.getTitle(), url: s.win.webContents.getURL(),
        visible: s.win.isVisible(), ageMs: Date.now() - s.createdAt,
      }));
      return { count: desktops.length, desktops };
    },
  }),
];

export function closeAllBrowserSessions() {
  for (const s of sessions.values()) { try { s.win.destroy(); } catch { /* ignore */ } }
  sessions.clear();
}
