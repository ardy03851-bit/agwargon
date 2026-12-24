import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { shell } from 'electron';
import { defineTool, ensureDir, globToRegExp, humanBytes, pathExists, resolvePath, walkSync } from './types';

const S = (props: Record<string, any>, required: string[] = []) => ({
  type: 'object' as const, properties: props, required, additionalProperties: false,
});

const pStr = (description: string, extra: Record<string, any> = {}) => ({ type: 'string', description, ...extra });
const pNum = (description: string) => ({ type: 'number', description });
const pBool = (description: string) => ({ type: 'boolean', description });

export const fsTools = [
  defineTool({
    name: 'fs_read_file', category: 'Filesystem', risk: 'safe', core: true,
    description: 'Read a UTF-8 text file. Returns numbered lines when numbering is requested. Supports offset/limit for large files.',
    params: S({
      path: pStr('File path, absolute or relative to the workspace'),
      offset: pNum('First line (1-based). Optional.'),
      limit: pNum('Max lines to return. Default 2000.'),
      numbering: pBool('Prefix each line with its line number.'),
    }, ['path']),
    async run(a, ctx) {
      const file = ctx.resolvePath(a.path);
      const stat = await fsp.stat(file);
      if (stat.size > 8 * 1024 * 1024) throw new Error(`File is ${humanBytes(stat.size)} — too large to read directly. Use fs_search_content or read a range.`);
      let text = await fsp.readFile(file, 'utf8');
      const allLines = text.split('\n');
      const offset = Math.max(1, Number(a.offset) || 1);
      const limit = Math.min(Math.max(Number(a.limit) || 2000, 1), 8000);
      const slice = allLines.slice(offset - 1, offset - 1 + limit);
      if (a.numbering) text = slice.map((l, i) => `${String(offset + i).padStart(5)}  ${l}`).join('\n');
      else text = slice.join('\n');
      return { path: file, bytes: stat.size, lines: allLines.length, shown: slice.length, content: text };
    },
  }),
  defineTool({
    name: 'fs_write_file', category: 'Filesystem', risk: 'write', core: true,
    description: 'Create or overwrite a file with exact content. Parent directories are created automatically.',
    params: S({
      path: pStr('Destination path'),
      content: pStr('Full file content'),
      createDirs: pBool('Create parent directories. Default true.'),
    }, ['path', 'content']),
    async run(a, ctx) {
      const file = ctx.resolvePath(a.path);
      if (a.createDirs !== false) await ensureDir(path.dirname(file));
      await fsp.writeFile(file, String(a.content ?? ''), 'utf8');
      const stat = await fsp.stat(file);
      return { path: file, bytes: stat.size, written: true };
    },
  }),
  defineTool({
    name: 'fs_append_file', category: 'Filesystem', risk: 'write',
    description: 'Append text to a file, creating it if missing.',
    params: S({ path: pStr('File path'), content: pStr('Text to append'), newline: pBool('Prepend a newline first.') }, ['path', 'content']),
    async run(a, ctx) {
      const file = ctx.resolvePath(a.path);
      await ensureDir(path.dirname(file));
      const prefix = a.newline === false ? '' : '\n';
      await fsp.appendFile(file, prefix + String(a.content ?? ''), 'utf8');
      return { path: file, appended: true };
    },
  }),
  defineTool({
    name: 'fs_edit_file', category: 'Filesystem', risk: 'write', core: true,
    description: 'Replace an exact string in a file. Fails if the search text is missing or ambiguous, which keeps edits honest. Use replaceAll for repeats.',
    params: S({
      path: pStr('File path'),
      find: pStr('Exact text to find'),
      replace: pStr('Replacement text'),
      replaceAll: pBool('Replace every occurrence.'),
    }, ['path', 'find', 'replace']),
    async run(a, ctx) {
      const file = ctx.resolvePath(a.path);
      const original = await fsp.readFile(file, 'utf8');
      const find = String(a.find);
      const count = original.split(find).length - 1;
      if (count === 0) throw new Error('Search text not found. Read the file first and match exactly, including indentation.');
      if (count > 1 && !a.replaceAll) throw new Error(`Search text appears ${count} times. Include more context or set replaceAll.`);
      const next = a.replaceAll ? original.split(find).join(String(a.replace)) : original.replace(find, String(a.replace));
      await fsp.writeFile(file, next, 'utf8');
      return { path: file, replacements: a.replaceAll ? count : 1, bytes: Buffer.byteLength(next) };
    },
  }),
  defineTool({
    name: 'fs_list_dir', category: 'Filesystem', risk: 'safe', core: true,
    description: 'List directory contents with sizes and modified times. Set recursive for a shallow tree.',
    params: S({
      path: pStr('Directory path (default: workspace)'),
      recursive: pBool('Walk subdirectories.'),
      depth: pNum('Max depth when recursive. Default 2.'),
      showHidden: pBool('Include dotfiles.'),
    }),
    async run(a, ctx) {
      const dir = ctx.resolvePath(a.path || '.');
      const depth = Math.min(Number(a.depth) || 2, 6);
      const results: any[] = [];
      async function walk(current: string, level: number) {
        const entries = await fsp.readdir(current, { withFileTypes: true });
        for (const e of entries) {
          if (!a.showHidden && e.name.startsWith('.')) continue;
          const full = path.join(current, e.name);
          let stat: fs.Stats | null = null;
          try { stat = await fsp.stat(full); } catch { /* ignore */ }
          results.push({
            name: e.name,
            path: path.relative(dir, full) || '.',
            type: e.isDirectory() ? 'dir' : 'file',
            size: e.isDirectory() ? undefined : stat?.size,
            sizeHuman: e.isDirectory() ? undefined : humanBytes(stat?.size ?? 0),
            modified: stat ? new Date(stat.mtimeMs).toISOString() : undefined,
          });
          if (e.isDirectory() && a.recursive && level < depth && results.length < 600) {
            await walk(full, level + 1);
          }
        }
      }
      await walk(dir, 1);
      return { path: dir, count: results.length, entries: results };
    },
  }),
  defineTool({
    name: 'fs_tree', category: 'Filesystem', risk: 'safe', core: true,
    description: 'Render a compact ASCII directory tree, useful for understanding project structure quickly.',
    params: S({ path: pStr('Root path'), depth: pNum('Max depth. Default 3.'), maxEntries: pNum('Entry budget. Default 300.') }),
    async run(a, ctx) {
      const root = ctx.resolvePath(a.path || '.');
      const maxDepth = Math.min(Number(a.depth) || 3, 8);
      const maxEntries = Math.min(Number(a.maxEntries) || 300, 2000);
      const ignore = new Set(['node_modules', '.git', 'dist', 'build', '__pycache__', '.venv', 'target', '.next']);
      let count = 0;
      const lines: string[] = [path.basename(root) + '/'];
      async function walk(dir: string, prefix: string, depth: number) {
        if (depth > maxDepth || count > maxEntries) return;
        let entries: fs.Dirent[];
        try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
        entries = entries.filter((e) => !ignore.has(e.name) && !e.name.startsWith('.')).sort((x, y) => Number(y.isDirectory()) - Number(x.isDirectory()) || x.name.localeCompare(y.name));
        for (let i = 0; i < entries.length; i++) {
          if (count++ > maxEntries) { lines.push(prefix + '└── …'); return; }
          const e = entries[i];
          const last = i === entries.length - 1;
          lines.push(`${prefix}${last ? '└── ' : '├── '}${e.name}${e.isDirectory() ? '/' : ''}`);
          if (e.isDirectory()) await walk(path.join(dir, e.name), prefix + (last ? '    ' : '│   '), depth + 1);
        }
      }
      await walk(root, '', 1);
      return { tree: lines.join('\n'), truncated: count > maxEntries };
    },
  }),
  defineTool({
    name: 'fs_stat', category: 'Filesystem', risk: 'safe',
    description: 'Get size, type, permissions and timestamps for a path.',
    params: S({ path: pStr('Path') }, ['path']),
    async run(a, ctx) {
      const p = ctx.resolvePath(a.path);
      const st = await fsp.stat(p);
      return {
        path: p, type: st.isDirectory() ? 'dir' : 'file', size: st.size, sizeHuman: humanBytes(st.size),
        created: st.birthtime.toISOString(), modified: st.mtime.toISOString(), mode: st.mode.toString(8),
        readable: (st.mode & 0o400) !== 0,
      };
    },
  }),
  defineTool({
    name: 'fs_mkdir', category: 'Filesystem', risk: 'write',
    description: 'Create a directory and any missing parents.',
    params: S({ path: pStr('Directory path') }, ['path']),
    async run(a, ctx) {
      const p = ctx.resolvePath(a.path);
      await fsp.mkdir(p, { recursive: true });
      return { created: p };
    },
  }),
  defineTool({
    name: 'fs_remove', category: 'Filesystem', risk: 'danger',
    description: 'Delete a file or directory. Requires recursive for non-empty directories. Prefer moving to trash when unsure.',
    params: S({ path: pStr('Path to delete'), recursive: pBool('Delete directory contents recursively.') }, ['path']),
    async run(a, ctx) {
      const p = ctx.resolvePath(a.path);
      const st = await fsp.stat(p);
      if (st.isDirectory() && !a.recursive) {
        const entries = await fsp.readdir(p);
        if (entries.length) throw new Error('Directory is not empty. Pass recursive: true to delete it.');
        await fsp.rmdir(p);
      } else {
        await fsp.rm(p, { recursive: Boolean(a.recursive), force: false });
      }
      return { removed: p };
    },
  }),
  defineTool({
    name: 'fs_move', category: 'Filesystem', risk: 'write',
    description: 'Move or rename a file or directory.',
    params: S({ from: pStr('Source'), to: pStr('Destination'), overwrite: pBool('Replace existing destination.') }, ['from', 'to']),
    async run(a, ctx) {
      const from = ctx.resolvePath(a.from);
      const to = ctx.resolvePath(a.to);
      await ensureDir(path.dirname(to));
      if (!a.overwrite && await pathExists(to)) throw new Error('Destination exists. Pass overwrite: true to replace it.');
      if (a.overwrite) await fsp.rm(to, { recursive: true, force: true });
      await fsp.rename(from, to).catch(async (err) => {
        if (err.code === 'EXDEV') {
          await fsp.cp(from, to, { recursive: true });
          await fsp.rm(from, { recursive: true, force: true });
        } else throw err;
      });
      return { moved: true, from, to };
    },
  }),
  defineTool({
    name: 'fs_copy', category: 'Filesystem', risk: 'write',
    description: 'Copy a file or directory tree.',
    params: S({ from: pStr('Source'), to: pStr('Destination'), overwrite: pBool('Overwrite destination.') }, ['from', 'to']),
    async run(a, ctx) {
      const from = ctx.resolvePath(a.from);
      const to = ctx.resolvePath(a.to);
      if (!a.overwrite && await pathExists(to)) throw new Error('Destination exists. Pass overwrite: true.');
      await ensureDir(path.dirname(to));
      await fsp.cp(from, to, { recursive: true, force: Boolean(a.overwrite) });
      return { copied: true, from, to };
    },
  }),
  defineTool({
    name: 'fs_search_content', category: 'Filesystem', risk: 'safe', core: true,
    description: 'Search file contents across a directory. Supports plain text or regular expressions, glob filters and context lines.',
    params: S({
      query: pStr('Text or pattern to find'),
      path: pStr('Directory to search (default workspace)'),
      regex: pBool('Treat query as a regular expression.'),
      glob: pStr('Only search matching files, e.g. **/*.ts'),
      maxResults: pNum('Result cap. Default 60.'),
      caseSensitive: pBool('Case sensitive matching.'),
    }, ['query']),
    async run(a, ctx) {
      const root = ctx.resolvePath(a.path || '.');
      const files = walkSync(root, 6000);
      const globRe = a.glob ? globToRegExp(a.glob) : null;
      let re: RegExp;
      try {
        re = a.regex ? new RegExp(String(a.query), a.caseSensitive ? 'g' : 'gi') : new RegExp(String(a.query).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), a.caseSensitive ? 'g' : 'gi');
      } catch (err: any) { throw new Error(`Invalid pattern: ${err.message}`); }
      const maxResults = Math.min(Number(a.maxResults) || 60, 400);
      const matches: any[] = [];
      for (const file of files) {
        if (matches.length >= maxResults) break;
        if (globRe && !globRe.test(file.replace(/\\/g, '/'))) continue;
        let st: fs.Stats;
        try { st = await fsp.stat(file); } catch { continue; }
        if (st.size > 2.5 * 1024 * 1024) continue;
        let text: string;
        try { text = await fsp.readFile(file, 'utf8'); } catch { continue; }
        if (text.includes('\u0000')) continue;
        const lines = text.split('\n');
        for (let i = 0; i < lines.length; i++) {
          re.lastIndex = 0;
          if (re.test(lines[i])) {
            matches.push({ file: path.relative(root, file), line: i + 1, text: lines[i].trim().slice(0, 240) });
            if (matches.length >= maxResults) break;
          }
        }
      }
      return { root, matches, count: matches.length, scanned: files.length };
    },
  }),
  defineTool({
    name: 'fs_search_files', category: 'Filesystem', risk: 'safe',
    description: 'Find files by name glob pattern.',
    params: S({ pattern: pStr('Glob, e.g. **/*.json or config*'), path: pStr('Root directory'), maxResults: pNum('Cap, default 100.') }, ['pattern']),
    async run(a, ctx) {
      const root = ctx.resolvePath(a.path || '.');
      const re = globToRegExp(String(a.pattern));
      const max = Math.min(Number(a.maxResults) || 100, 1000);
      const files = walkSync(root, 12000);
      const found = files.filter((f) => re.test(f.replace(/\\/g, '/'))).slice(0, max).map((f) => path.relative(root, f));
      return { root, found, count: found.length };
    },
  }),
  defineTool({
    name: 'fs_hash', category: 'Filesystem', risk: 'safe',
    description: 'Compute a checksum (md5, sha1, sha256, sha512) of a file.',
    params: S({ path: pStr('File'), algorithm: pStr('Hash algorithm. Default sha256.') }, ['path']),
    async run(a, ctx) {
      const p = ctx.resolvePath(a.path);
      const buf = await fsp.readFile(p);
      const algo = ['md5', 'sha1', 'sha256', 'sha512'].includes(a.algorithm) ? a.algorithm : 'sha256';
      return { path: p, algorithm: algo, hash: crypto.createHash(algo).update(buf).digest('hex') };
    },
  }),
  defineTool({
    name: 'fs_read_json', category: 'Filesystem', risk: 'safe',
    description: 'Read and parse a JSON file, optionally returning only a dot-path branch.',
    params: S({ path: pStr('JSON file'), selector: pStr('Dot path within the document, e.g. scripts.build') }, ['path']),
    async run(a, ctx) {
      const p = ctx.resolvePath(a.path);
      const data = JSON.parse(await fsp.readFile(p, 'utf8'));
      if (!a.selector) return data;
      let cur: any = data;
      for (const key of String(a.selector).split('.')) {
        if (cur == null) return { value: null };
        cur = cur[key];
      }
      return { value: cur };
    },
  }),
  defineTool({
    name: 'fs_write_json', category: 'Filesystem', risk: 'write',
    description: 'Write an object as formatted JSON, with optional deep merge into an existing file.',
    params: S({ path: pStr('JSON file'), data: { type: 'object', description: 'JSON value to write' }, merge: pBool('Deep merge into existing JSON.') }, ['path', 'data']),
    async run(a, ctx) {
      const p = ctx.resolvePath(a.path);
      await ensureDir(path.dirname(p));
      let out = a.data;
      if (a.merge && await pathExists(p)) {
        try {
          const existing = JSON.parse(await fsp.readFile(p, 'utf8'));
          out = deepMerge(existing, a.data);
        } catch { /* overwrite invalid json */ }
      }
      await fsp.writeFile(p, JSON.stringify(out, null, 2), 'utf8');
      return { path: p, written: true };
    },
  }),
  defineTool({
    name: 'fs_temp_dir', category: 'Filesystem', risk: 'safe',
    description: 'Create a fresh temporary directory and return its path.',
    params: S({ prefix: pStr('Name prefix') }),
    async run(a) {
      const dir = await fsp.mkdtemp(path.join(os.tmpdir(), `${a.prefix || 'agwargon'}-`));
      return { path: dir };
    },
  }),
  defineTool({
    name: 'fs_disk_usage', category: 'Filesystem', risk: 'safe',
    description: 'Report free and total disk space plus the size of a directory tree.',
    params: S({ path: pStr('Directory to measure (default workspace)') }),
    async run(a, ctx) {
      const dir = ctx.resolvePath(a.path || '.');
      let total = 0;
      let files = 0;
      for (const f of walkSync(dir, 8000)) {
        try { const st = await fsp.stat(f); total += st.size; files++; } catch { /* ignore */ }
      }
      return { path: dir, files, bytes: total, human: humanBytes(total) };
    },
  }),
  defineTool({
    name: 'fs_open_in_explorer', category: 'Filesystem', risk: 'write',
    description: 'Reveal a file or folder in the system file manager.',
    params: S({ path: pStr('Path to reveal') }, ['path']),
    async run(a, ctx) {
      const p = ctx.resolvePath(a.path);
      const st = await fsp.stat(p);
      if (st.isDirectory()) shell.openPath(p);
      else shell.showItemInFolder(p);
      return { opened: p };
    },
  }),
  defineTool({
    name: 'fs_bulk_replace', category: 'Filesystem', risk: 'write',
    description: 'Apply a find/replace across many files matching a glob, reporting each change. Useful for refactors.',
    params: S({
      root: pStr('Directory root'), glob: pStr('File glob, e.g. **/*.ts'),
      find: pStr('Text or regex to find'), replace: pStr('Replacement'),
      regex: pBool('Treat find as regex.'), dryRun: pBool('Only report what would change.'),
    }, ['root', 'glob', 'find', 'replace']),
    async run(a, ctx) {
      const root = ctx.resolvePath(a.root);
      const re = a.regex ? new RegExp(String(a.find), 'g') : new RegExp(String(a.find).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g');
      const glob = globToRegExp(String(a.glob));
      const changed: any[] = [];
      for (const file of walkSync(root, 8000)) {
        if (!glob.test(file.replace(/\\/g, '/'))) continue;
        let text: string;
        try { text = await fsp.readFile(file, 'utf8'); } catch { continue; }
        if (!re.test(text)) continue;
        const count = (text.match(re) || []).length;
        if (!a.dryRun) await fsp.writeFile(file, text.replace(re, String(a.replace)), 'utf8');
        changed.push({ file: path.relative(root, file), replacements: count });
      }
      return { dryRun: Boolean(a.dryRun), filesChanged: changed.length, changed };
    },
  }),
];

function deepMerge(base: any, patch: any): any {
  if (Array.isArray(patch) || typeof patch !== 'object' || patch === null) return patch;
  if (typeof base !== 'object' || base === null || Array.isArray(base)) return patch;
  const out: any = { ...base };
  for (const [k, v] of Object.entries(patch)) out[k] = deepMerge(base[k], v);
  return out;
}
