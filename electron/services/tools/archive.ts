import fsp from 'node:fs/promises';
import path from 'node:path';
import { createGzip, createGunzip } from 'node:zlib';
import { pipeline } from 'node:stream/promises';
import { createReadStream, createWriteStream } from 'node:fs';
import JSZip from 'jszip';
import { defineTool, ensureDir, humanBytes, pathExists, runProcess, walkSync } from './types';

const S = (props: Record<string, any>, required: string[] = []) => ({
  type: 'object' as const, properties: props, required, additionalProperties: false,
});
const pStr = (description: string, extra: Record<string, any> = {}) => ({ type: 'string', description, ...extra });
const pBool = (description: string) => ({ type: 'boolean', description });
const pNum = (description: string) => ({ type: 'number', description });

function safeJoin(dest: string, entry: string): string {
  const target = path.resolve(dest, entry);
  const root = path.resolve(dest);
  if (!target.startsWith(root + path.sep) && target !== root) {
    throw new Error(`Blocked unsafe archive path: ${entry}`);
  }
  return target;
}

async function collectFiles(inputs: string[], baseDir: string): Promise<{ rel: string; abs: string }[]> {
  const out: { rel: string; abs: string }[] = [];
  for (const input of inputs) {
    const stat = await fsp.stat(input).catch(() => null);
    if (!stat) throw new Error(`Path not found: ${input}`);
    if (stat.isFile()) {
      out.push({ rel: path.relative(baseDir, input).replace(/\\/g, '/'), abs: input });
    } else {
      for (const file of walkSync(input, 12000)) {
        out.push({ rel: path.relative(baseDir, file).replace(/\\/g, '/'), abs: file });
      }
    }
  }
  return out;
}

export const archiveTools = [
  defineTool({
    name: 'archive_zip_create', category: 'Archives', risk: 'write', core: true,
    description: 'Create a ZIP archive from files or folders, with optional glob excludes.',
    params: S({
      destination: pStr('Output .zip path'),
      sources: { type: 'array', items: { type: 'string' }, description: 'Files or directories to include' },
      baseDir: pStr('Base directory for archive paths (default: workspace)'),
      exclude: { type: 'array', items: { type: 'string' }, description: 'Substrings to exclude, e.g. node_modules' },
      compression: pStr('STORE | DEFLATE. Default DEFLATE.'),
    }, ['destination', 'sources']),
    async run(a, ctx) {
      const dest = ctx.resolvePath(a.destination);
      const base = ctx.resolvePath(a.baseDir || '.');
      const sources = (a.sources as string[]).map((s) => ctx.resolvePath(s));
      const excludes = (a.exclude as string[] | undefined) ?? ['node_modules', '.git'];
      const files = (await collectFiles(sources, base)).filter((f) => !excludes.some((e) => f.rel.includes(e)));
      const zip = new JSZip();
      for (const f of files) {
        zip.file(f.rel, await fsp.readFile(f.abs), { binary: true });
      }
      const buffer = await zip.generateAsync({
        type: 'nodebuffer',
        compression: a.compression === 'STORE' ? 'STORE' : 'DEFLATE',
        compressionOptions: { level: 6 },
      });
      await ensureDir(path.dirname(dest));
      await fsp.writeFile(dest, buffer);
      return { path: dest, files: files.length, bytes: buffer.length, human: humanBytes(buffer.length) };
    },
  }),
  defineTool({
    name: 'archive_zip_extract', category: 'Archives', risk: 'write', core: true,
    description: 'Extract a ZIP archive safely, blocking path traversal. Returns the extracted file list.',
    params: S({ archive: pStr('Zip file'), destination: pStr('Target folder'), include: pStr('Optional substring filter') }, ['archive', 'destination']),
    async run(a, ctx) {
      const file = ctx.resolvePath(a.archive);
      const dest = ctx.resolvePath(a.destination);
      const zip = await JSZip.loadAsync(await fsp.readFile(file));
      await ensureDir(dest);
      const written: string[] = [];
      const entries = Object.values(zip.files);
      for (const entry of entries) {
        if (entry.dir) continue;
        if (a.include && !entry.name.includes(a.include)) continue;
        const target = safeJoin(dest, entry.name);
        await ensureDir(path.dirname(target));
        await fsp.writeFile(target, await entry.async('nodebuffer'));
        written.push(entry.name);
      }
      return { destination: dest, extracted: written.length, files: written.slice(0, 200) };
    },
  }),
  defineTool({
    name: 'archive_zip_list', category: 'Archives', risk: 'safe',
    description: 'List the contents of a ZIP archive with uncompressed sizes.',
    params: S({ archive: pStr('Zip file') }, ['archive']),
    async run(a, ctx) {
      const file = ctx.resolvePath(a.archive);
      const zip = await JSZip.loadAsync(await fsp.readFile(file));
      const entries = Object.values(zip.files).map((e) => ({
        name: e.name, dir: e.dir, size: (e as any)._data?.uncompressedSize ?? undefined,
      }));
      return { archive: file, count: entries.length, entries: entries.slice(0, 500) };
    },
  }),
  defineTool({
    name: 'archive_zip_add', category: 'Archives', risk: 'write',
    description: 'Add files to an existing ZIP archive, creating it if missing.',
    params: S({ archive: pStr('Zip file'), sources: { type: 'array', items: { type: 'string' }, description: 'Files to add' }, baseDir: pStr('Base directory') }, ['archive', 'sources']),
    async run(a, ctx) {
      const file = ctx.resolvePath(a.archive);
      const base = ctx.resolvePath(a.baseDir || '.');
      const zip = await pathExists(file) ? await JSZip.loadAsync(await fsp.readFile(file)) : new JSZip();
      const files = await collectFiles((a.sources as string[]).map((s) => ctx.resolvePath(s)), base);
      for (const f of files) zip.file(f.rel, await fsp.readFile(f.abs));
      const buf = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
      await ensureDir(path.dirname(file));
      await fsp.writeFile(file, buf);
      return { path: file, added: files.length, bytes: buf.length };
    },
  }),
  defineTool({
    name: 'archive_tar_create', category: 'Archives', risk: 'write',
    description: 'Create a .tar or .tar.gz archive from files or folders.',
    params: S({ destination: pStr('.tar or .tar.gz path'), sources: { type: 'array', items: { type: 'string' } }, baseDir: pStr('Base directory') }, ['destination', 'sources']),
    async run(a, ctx) {
      const dest = ctx.resolvePath(a.destination);
      const base = ctx.resolvePath(a.baseDir || '.');
      const files = await collectFiles((a.sources as string[]).map((s) => ctx.resolvePath(s)), base);
      const tmpTar = dest.endsWith('.gz') ? `${dest}.tmp.tar` : dest;
      await ensureDir(path.dirname(dest));
      const tar = await import('tar');
      await tar.c({ file: tmpTar, cwd: base, portable: true }, files.map((f) => f.rel));
      if (dest.endsWith('.gz')) {
        await pipeline(createReadStream(tmpTar), createGzip(), createWriteStream(dest));
        await fsp.rm(tmpTar, { force: true });
      }
      const st = await fsp.stat(dest);
      return { path: dest, files: files.length, bytes: st.size, human: humanBytes(st.size) };
    },
  }),
  defineTool({
    name: 'archive_tar_extract', category: 'Archives', risk: 'write',
    description: 'Extract a .tar, .tar.gz or .tgz archive.',
    params: S({ archive: pStr('Archive path'), destination: pStr('Target folder') }, ['archive', 'destination']),
    async run(a, ctx) {
      const file = ctx.resolvePath(a.archive);
      const dest = ctx.resolvePath(a.destination);
      await ensureDir(dest);
      const tar = await import('tar');
      await tar.x({ file, cwd: dest, strict: true });
      const files = walkSync(dest, 2000).map((f) => path.relative(dest, f));
      return { destination: dest, extracted: files.length, files: files.slice(0, 200) };
    },
  }),
  defineTool({
    name: 'archive_gzip', category: 'Archives', risk: 'write',
    description: 'Gzip-compress a single file.',
    params: S({ source: pStr('Input file'), destination: pStr('Output .gz path (optional)') }, ['source']),
    async run(a, ctx) {
      const src = ctx.resolvePath(a.source);
      const dest = ctx.resolvePath(a.destination || `${a.source}.gz`);
      await pipeline(createReadStream(src), createGzip({ level: 9 }), createWriteStream(dest));
      const st = await fsp.stat(dest);
      return { path: dest, bytes: st.size, human: humanBytes(st.size) };
    },
  }),
  defineTool({
    name: 'archive_gunzip', category: 'Archives', risk: 'write',
    description: 'Decompress a .gz file.',
    params: S({ source: pStr('Input .gz'), destination: pStr('Output path') }, ['source']),
    async run(a, ctx) {
      const src = ctx.resolvePath(a.source);
      const dest = ctx.resolvePath(a.destination || src.replace(/\.gz$/, ''));
      await pipeline(createReadStream(src), createGunzip(), createWriteStream(dest));
      const st = await fsp.stat(dest);
      return { path: dest, bytes: st.size, human: humanBytes(st.size) };
    },
  }),
  defineTool({
    name: 'archive_inspect', category: 'Archives', risk: 'safe', core: true,
    description: 'Identify a file type from its magic bytes (zip, gzip, tar, png, jpeg, pdf, docx/xlsx, exe, 7z, rar) and basic metadata.',
    params: S({ path: pStr('File to inspect') }, ['path']),
    async run(a, ctx) {
      const file = ctx.resolvePath(a.path);
      const fh = await fsp.open(file, 'r');
      const buf = Buffer.alloc(512);
      await fh.read(buf, 0, 512, 0);
      await fh.close();
      const st = await fsp.stat(file);
      let type = 'unknown';
      let details: Record<string, unknown> = {};
      if (buf[0] === 0x50 && buf[1] === 0x4b) {
        type = 'zip';
        try {
          const zip = await JSZip.loadAsync(await fsp.readFile(file));
          const names = Object.keys(zip.files);
          if (names.some((n) => n.startsWith('word/'))) type = 'docx';
          else if (names.some((n) => n.startsWith('xl/'))) type = 'xlsx';
          else if (names.some((n) => n.startsWith('ppt/'))) type = 'pptx';
          details.entries = names.length;
          details.preview = names.slice(0, 20);
        } catch { /* ignore */ }
      } else if (buf[0] === 0x1f && buf[1] === 0x8b) type = 'gzip';
      else if (buf.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') type = 'png';
      else if (buf[0] === 0xff && buf[1] === 0xd8) type = 'jpeg';
      else if (buf.subarray(0, 5).toString() === '%PDF-') type = 'pdf';
      else if (buf.subarray(0, 2).toString() === 'MZ') type = 'exe';
      else if (buf.subarray(0, 6).toString() === '7z\xbc\xaf\x27\x1c') type = '7z';
      else if (buf.subarray(0, 4).toString() === 'Rar!') type = 'rar';
      else if (buf.subarray(257, 262).toString() === 'ustar') type = 'tar';
      else if (buf.subarray(0, 4).toString() === 'GIF8') type = 'gif';
      return { path: file, type, bytes: st.size, human: humanBytes(st.size), details };
    },
  }),
  defineTool({
    name: 'archive_extract_any', category: 'Archives', risk: 'write',
    description: 'Detect and extract any supported archive (zip, tar, tar.gz, tgz, gz) into a folder.',
    params: S({ archive: pStr('Archive path'), destination: pStr('Target folder') }, ['archive', 'destination']),
    async run(a, ctx) {
      const file = ctx.resolvePath(a.archive);
      const dest = ctx.resolvePath(a.destination);
      const lower = file.toLowerCase();
      if (lower.endsWith('.zip') || lower.endsWith('.docx') || lower.endsWith('.xlsx')) {
        const zip = await JSZip.loadAsync(await fsp.readFile(file));
        await ensureDir(dest);
        let n = 0;
        for (const entry of Object.values(zip.files)) {
          if (entry.dir) continue;
          const target = safeJoin(dest, entry.name);
          await ensureDir(path.dirname(target));
          await fsp.writeFile(target, await entry.async('nodebuffer'));
          n++;
        }
        return { type: 'zip', destination: dest, extracted: n };
      }
      if (lower.endsWith('.tar.gz') || lower.endsWith('.tgz') || lower.endsWith('.tar')) {
        await ensureDir(dest);
        const tar = await import('tar');
        await tar.x({ file, cwd: dest });
        return { type: 'tar', destination: dest, extracted: walkSync(dest, 8000).length };
      }
      if (lower.endsWith('.gz')) {
        const out = path.join(dest, path.basename(file).replace(/\.gz$/, ''));
        await ensureDir(dest);
        await pipeline(createReadStream(file), createGunzip(), createWriteStream(out));
        return { type: 'gzip', destination: out };
      }
      throw new Error('Unsupported archive type. Supported: zip, tar, tar.gz, tgz, gz.');
    },
  }),
  defineTool({
    name: 'build_python_exe', category: 'Build', risk: 'danger',
    description: 'Compile a Python script into a standalone Windows executable with PyInstaller (onefile, no console optional).',
    params: S({ script: pStr('Python entry file'), outDir: pStr('Output directory'), name: pStr('Executable name'), console: pBool('Keep console window') }, ['script']),
    async run(a, ctx) {
      const script = ctx.resolvePath(a.script);
      const out = ctx.resolvePath(a.outDir || path.join(ctx.workspace, 'dist-exe'));
      await ensureDir(out);
      const args = ['-m', 'PyInstaller', '--onefile', '--distpath', out, '--workpath', path.join(out, '_work'), '--specpath', path.join(out, '_spec'), a.console === false ? '--noconsole' : '--console'];
      if (a.name) args.push('--name', String(a.name));
      args.push(script);
      const res = await runProcess(process.platform === 'win32' ? 'python' : 'python3', args, { cwd: ctx.workspace, timeoutMs: 900000 });
      if (res.code !== 0) throw new Error(`PyInstaller failed. ${res.stderr.slice(0, 1200)}`);
      const exe = path.join(out, `${a.name || path.basename(script, '.py')}${process.platform === 'win32' ? '.exe' : ''}`);
      return { output: exe, exists: await pathExists(exe), log: res.stdout.slice(-1500) };
    },
  }),
  defineTool({
    name: 'build_node_bundle', category: 'Build', risk: 'write',
    description: 'Bundle a Node/TypeScript app into a single portable .mjs file with esbuild, plus a launcher script.',
    params: S({ entry: pStr('Entry file'), outDir: pStr('Output directory'), name: pStr('Bundle name') }, ['entry']),
    async run(a, ctx) {
      const entry = ctx.resolvePath(a.entry);
      const outDir = ctx.resolvePath(a.outDir || path.join(ctx.workspace, 'dist-bundle'));
      await ensureDir(outDir);
      const name = (a.name || 'app').replace(/[^a-z0-9-_]/gi, '-');
      const outfile = path.join(outDir, `${name}.mjs`);
      const res = await runProcess('npx', ['--yes', 'esbuild', entry, '--bundle', '--platform=node', '--format=esm', `--outfile=${outfile}`], {
        cwd: ctx.workspace, timeoutMs: 240000, shell: process.platform === 'win32',
      });
      if (res.code !== 0) throw new Error(`Bundle failed: ${res.stderr.slice(0, 900)}`);
      const launcher = process.platform === 'win32'
        ? path.join(outDir, `${name}.bat`)
        : path.join(outDir, `${name}.sh`);
      await fsp.writeFile(launcher, process.platform === 'win32' ? `@echo off\r\nnode "%~dp0${name}.mjs" %*\r\n` : `#!/bin/sh\nnode "$(dirname "$0")/${name}.mjs" "$@"\n`, 'utf8');
      const st = await fsp.stat(outfile);
      return { bundle: outfile, launcher, bytes: st.size, human: humanBytes(st.size) };
    },
  }),
  defineTool({
    name: 'build_electron_installer', category: 'Build', risk: 'danger',
    description: 'Build a Windows installer for an Electron project using electron-builder. The project must already have electron and electron-builder installed.',
    params: S({ projectDir: pStr('Electron project root'), target: pStr('nsis | portable | zip. Default nsis') }),
    async run(a, ctx) {
      const dir = ctx.resolvePath(a.projectDir || '.');
      const target = a.target || 'nsis';
      const res = await runProcess('npx', ['electron-builder', '--win', target, '--x64'], {
        cwd: dir, timeoutMs: 1800000, shell: process.platform === 'win32',
      });
      if (res.code !== 0) throw new Error(`electron-builder failed: ${res.stderr.slice(0, 1500)}`);
      return { ok: true, target, log: res.stdout.slice(-2000) };
    },
  }),
];
