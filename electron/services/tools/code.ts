import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { defineTool, ensureDir, humanBytes, pathExists, runProcess, walkSync, windowsPowerShell } from './types';

const S = (props: Record<string, any>, required: string[] = []) => ({
  type: 'object' as const, properties: props, required, additionalProperties: false,
});
const pStr = (description: string, extra: Record<string, any> = {}) => ({ type: 'string', description, ...extra });
const pNum = (description: string) => ({ type: 'number', description });
const pBool = (description: string) => ({ type: 'boolean', description });

async function writeTempScript(ext: string, code: string): Promise<string> {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'agwargon-run-'));
  const file = path.join(dir, `script.${ext}`);
  await fsp.writeFile(file, code, 'utf8');
  return file;
}

export const codeTools = [
  defineTool({
    name: 'code_run_node', category: 'Code', risk: 'danger', core: true,
    description: 'Execute JavaScript/TypeScript in Node. Pass either inline code or a file path. Returns stdout, stderr and exit code.',
    params: S({
      code: pStr('Inline JavaScript source. Ignored if file is set.'),
      file: pStr('Path to a JS file to run instead.'),
      cwd: pStr('Working directory'),
      timeoutMs: pNum('Timeout, default 60000.'),
      args: { type: 'array', items: { type: 'string' }, description: 'CLI arguments' },
    }),
    async run(a, ctx) {
      if (!ctx.allowShell) throw new Error('Code execution is disabled in Settings → Tools.');
      let file = a.file ? ctx.resolvePath(a.file) : '';
      let cleanup: string | null = null;
      if (!file) {
        file = await writeTempScript('mjs', String(a.code || 'console.log("no code provided")'));
        cleanup = path.dirname(file);
      }
      try {
        const res = await runProcess(process.execPath, [file, ...(a.args || [])], {
          cwd: a.cwd ? ctx.resolvePath(a.cwd) : ctx.workspace,
          timeoutMs: Math.min(Number(a.timeoutMs) || 60000, 600000),
          env: { ELECTRON_RUN_AS_NODE: '1' },
        });
        return { ...res, file };
      } finally {
        if (cleanup) await fsp.rm(cleanup, { recursive: true, force: true }).catch(() => {});
      }
    },
  }),
  defineTool({
    name: 'code_run_python', category: 'Code', risk: 'danger', core: true,
    description: 'Execute Python. Pass inline code or a file. Requires Python on PATH.',
    params: S({
      code: pStr('Inline Python source'),
      file: pStr('Python file to execute'),
      cwd: pStr('Working directory'),
      timeoutMs: pNum('Timeout, default 60000'),
      args: { type: 'array', items: { type: 'string' }, description: 'CLI arguments' },
    }),
    async run(a, ctx) {
      if (!ctx.allowShell) throw new Error('Code execution is disabled in Settings → Tools.');
      let file = a.file ? ctx.resolvePath(a.file) : '';
      let cleanup: string | null = null;
      if (!file) {
        file = await writeTempScript('py', String(a.code || 'print("no code provided")'));
        cleanup = path.dirname(file);
      }
      try {
        const candidates = process.platform === 'win32' ? ['python', 'py', 'python3'] : ['python3', 'python'];
        let last: any = null;
        for (const bin of candidates) {
          const res = await runProcess(bin, [file, ...(a.args || [])], {
            cwd: a.cwd ? ctx.resolvePath(a.cwd) : ctx.workspace,
            timeoutMs: Math.min(Number(a.timeoutMs) || 60000, 600000),
          });
          last = res;
          // A bad working directory affects every candidate. Report it once
          // instead of claiming Python is missing.
          if (res.spawnError && /Working directory/i.test(res.stderr)) throw new Error(res.stderr);
          if (!res.spawnError) return { ...res, python: bin, file };
        }
        throw new Error(`Python not available. ${last?.stderr || ''}`);
      } finally {
        if (cleanup) await fsp.rm(cleanup, { recursive: true, force: true }).catch(() => {});
      }
    },
  }),
  defineTool({
    name: 'code_run_shell', category: 'Code', risk: 'danger', core: true,
    description: 'Run a shell command (PowerShell on Windows, /bin/sh elsewhere) and return its output. Keep commands non-interactive.',
    params: S({
      command: pStr('Command line'),
      cwd: pStr('Working directory'),
      timeoutMs: pNum('Timeout, default 120000'),
    }, ['command']),
    async run(a, ctx) {
      if (!ctx.allowShell) throw new Error('Shell access is disabled in Settings → Tools.');
      const isWin = process.platform === 'win32';
      const shell = isWin ? windowsPowerShell() : '/bin/sh';
      const args = isWin ? ['-NoProfile', '-NonInteractive', '-Command', String(a.command)] : ['-c', String(a.command)];
      const res = await runProcess(shell, args, {
        cwd: a.cwd ? ctx.resolvePath(a.cwd) : ctx.workspace,
        timeoutMs: Math.min(Number(a.timeoutMs) || 120000, 900000),
        maxOutput: 120000,
      });
      return res;
    },
  }),
  defineTool({
    name: 'code_git', category: 'Code', risk: 'write', core: true,
    description: 'Run a git command in a repository. Common: status, diff, log --oneline -n 20, add ., commit -m "msg", checkout -b name, init.',
    params: S({ args: { type: 'array', items: { type: 'string' }, description: 'Git arguments' }, cwd: pStr('Repository path') }, ['args']),
    async run(a, ctx) {
      const res = await runProcess('git', a.args || [], {
        cwd: a.cwd ? ctx.resolvePath(a.cwd) : ctx.workspace,
        timeoutMs: 90000,
      });
      if (res.code !== 0 && /not a git repository/i.test(res.stderr)) {
        return { ...res, hint: 'Not a git repository. Run ["init"] first or point cwd at a repo.' };
      }
      return res;
    },
  }),
  defineTool({
    name: 'code_package_manager', category: 'Code', risk: 'danger',
    description: 'Run npm/pnpm/yarn/pip commands, e.g. ["install","react"] or ["run","build"]. Detects the lockfile when manager is omitted.',
    params: S({
      manager: pStr('npm | pnpm | yarn | pip | uv. Auto-detected if omitted.'),
      args: { type: 'array', items: { type: 'string' }, description: 'Arguments' },
      cwd: pStr('Project directory'),
      timeoutMs: pNum('Timeout, default 300000'),
    }, ['args']),
    async run(a, ctx) {
      if (!ctx.allowShell) throw new Error('Package installs are disabled in Settings → Tools.');
      const cwd = a.cwd ? ctx.resolvePath(a.cwd) : ctx.workspace;
      let manager = a.manager;
      if (!manager) {
        if (await pathExists(path.join(cwd, 'pnpm-lock.yaml'))) manager = 'pnpm';
        else if (await pathExists(path.join(cwd, 'yarn.lock'))) manager = 'yarn';
        else if (await pathExists(path.join(cwd, 'requirements.txt'))) manager = 'pip';
        else manager = 'npm';
      }
      const bin = manager === 'pip' ? (process.platform === 'win32' ? 'pip' : 'pip3') : manager;
      const res = await runProcess(bin, a.args || [], {
        cwd, timeoutMs: Math.min(Number(a.timeoutMs) || 300000, 1200000), shell: process.platform === 'win32',
      });
      return { ...res, manager };
    },
  }),
  defineTool({
    name: 'code_apply_edits', category: 'Code', risk: 'write',
    description: 'Apply several find/replace edits across files in one call. Each edit is validated before nothing is written.',
    params: S({
      edits: {
        type: 'array',
        description: 'List of {path, find, replace, all?} edits',
        items: { type: 'object', properties: { path: pStr('File'), find: pStr('Exact text'), replace: pStr('New text'), all: pBool('Replace all') }, required: ['path', 'find', 'replace'] },
      },
    }, ['edits']),
    async run(a, ctx) {
      const planned: { file: string; next: string; count: number }[] = [];
      for (const edit of a.edits || []) {
        const file = ctx.resolvePath(edit.path);
        const original = await fsp.readFile(file, 'utf8');
        const count = original.split(edit.find).length - 1;
        if (count === 0) throw new Error(`No match in ${edit.path} for: ${String(edit.find).slice(0, 60)}`);
        if (count > 1 && !edit.all) throw new Error(`Ambiguous match (${count}) in ${edit.path}. Add context or set all: true.`);
        planned.push({ file, next: edit.all ? original.split(edit.find).join(edit.replace) : original.replace(edit.find, edit.replace), count });
      }
      for (const p of planned) await fsp.writeFile(p.file, p.next, 'utf8');
      return { applied: planned.map((p) => ({ file: p.file, replacements: p.count })) };
    },
  }),
  defineTool({
    name: 'code_analyze_project', category: 'Code', risk: 'safe', core: true,
    description: 'Analyse a project: languages, file counts, entry points, package scripts, dependencies and total size.',
    params: S({ path: pStr('Project root (default workspace)') }),
    async run(a, ctx) {
      const root = ctx.resolvePath(a.path || '.');
      const files = walkSync(root, 6000);
      const byExt = new Map<string, { count: number; bytes: number }>();
      let totalBytes = 0;
      for (const f of files) {
        let st; try { st = await fsp.stat(f); } catch { continue; }
        totalBytes += st.size;
        const ext = path.extname(f).toLowerCase() || 'no-ext';
        const entry = byExt.get(ext) || { count: 0, bytes: 0 };
        entry.count++; entry.bytes += st.size;
        byExt.set(ext, entry);
      }
      const languages: Record<string, number> = {};
      for (const [ext, v] of byExt) {
        const lang = EXTS[ext];
        if (lang) languages[lang] = (languages[lang] || 0) + v.count;
      }
      let pkg: any = null;
      const pkgPath = path.join(root, 'package.json');
      if (await pathExists(pkgPath)) {
        try {
          const j = JSON.parse(await fsp.readFile(pkgPath, 'utf8'));
          pkg = { name: j.name, version: j.version, scripts: j.scripts, dependencies: Object.keys(j.dependencies || {}), devDependencies: Object.keys(j.devDependencies || {}) };
        } catch { /* ignore */ }
      }
      const markers = ['README.md', 'Dockerfile', 'docker-compose.yml', '.github', 'tsconfig.json', 'vite.config.ts', 'next.config.js', 'vite.config.js', 'pyproject.toml', 'Cargo.toml', 'go.mod', 'requirements.txt', '.env', '.git'];
      const found = [];
      for (const m of markers) if (await pathExists(path.join(root, m))) found.push(m);
      return {
        root, files: files.length, totalBytes, humanSize: humanBytes(totalBytes),
        languages: Object.fromEntries(Object.entries(languages).sort((x, y) => y[1] - x[1])),
        extensions: [...byExt.entries()].sort((x, y) => y[1].count - x[1].count).slice(0, 12).map(([ext, v]) => ({ ext, ...v })),
        packageJson: pkg, markers: found,
      };
    },
  }),
  defineTool({
    name: 'code_find_todos', category: 'Code', risk: 'safe',
    description: 'Find TODO, FIXME, HACK and XXX comments with file and line.',
    params: S({ path: pStr('Directory'), maxResults: pNum('Cap, default 80') }),
    async run(a, ctx) {
      const root = ctx.resolvePath(a.path || '.');
      const re = /\b(TODO|FIXME|HACK|XXX|OPTIMIZE)\b[:\s-]*(.{0,140})/i;
      const out: any[] = [];
      const max = Math.min(Number(a.maxResults) || 80, 400);
      for (const file of walkSync(root, 6000)) {
        if (!/\.(ts|tsx|js|jsx|py|go|rs|java|c|cpp|h|css|scss|md|sh|rb|php|kt|swift)$/i.test(file)) continue;
        let text; try { text = await fsp.readFile(file, 'utf8'); } catch { continue; }
        text.split('\n').forEach((line, i) => {
          const m = line.match(re);
          if (m && out.length < max) out.push({ file: path.relative(root, file), line: i + 1, tag: m[1].toUpperCase(), text: m[2].trim() });
        });
        if (out.length >= max) break;
      }
      return { count: out.length, todos: out };
    },
  }),
  defineTool({
    name: 'code_scaffold', category: 'Code', risk: 'write',
    description: 'Scaffold a small project (web-app, node-cli, python-cli, express-api, react-component) into a directory with sensible files.',
    params: S({ template: pStr('web-app | node-cli | python-cli | express-api | react-component'), directory: pStr('Target directory'), name: pStr('Project name') }, ['template', 'directory']),
    async run(a, ctx) {
      const dir = ctx.resolvePath(a.directory);
      const name = String(a.name || path.basename(dir)).replace(/[^a-z0-9-_]/gi, '-').toLowerCase();
      await ensureDir(dir);
      const files: Record<string, string> = {};
      if (a.template === 'web-app') {
        files['index.html'] = `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8"/>\n<meta name="viewport" content="width=device-width,initial-scale=1"/>\n<title>${name}</title>\n<link rel="stylesheet" href="style.css"/>\n</head>\n<body>\n<main>\n<h1>${name}</h1>\n<p>Ready.</p>\n</main>\n<script src="app.js"></script>\n</body>\n</html>\n`;
        files['style.css'] = `:root{color-scheme:dark}body{margin:0;font-family:Inter,system-ui,sans-serif;background:#07080b;color:#e7ebf2;display:grid;place-items:center;min-height:100vh}main{max-width:640px;padding:48px}h1{font-size:34px;letter-spacing:-.02em}\n`;
        files['app.js'] = `console.log('${name} ready');\n`;
        files['README.md'] = `# ${name}\n\nStatic web app. Open index.html.\n`;
      } else if (a.template === 'express-api') {
        files['package.json'] = JSON.stringify({ name, version: '1.0.0', type: 'module', scripts: { start: 'node server.js' }, dependencies: { express: '^4.21.0' } }, null, 2);
        files['server.js'] = `import express from 'express';\nconst app = express();\napp.use(express.json());\napp.get('/health', (_req, res) => res.json({ ok: true }));\napp.listen(3000, () => console.log('http://localhost:3000'));\n`;
        files['README.md'] = `# ${name}\n\nnpm install && npm start\n`;
      } else if (a.template === 'python-cli') {
        files['main.py'] = `#!/usr/bin/env python3\nimport argparse\n\ndef main():\n    parser = argparse.ArgumentParser(description='${name}')\n    parser.add_argument('name', nargs='?', default='world')\n    args = parser.parse_args()\n    print(f'Hello, {args.name}!')\n\nif __name__ == '__main__':\n    main()\n`;
        files['README.md'] = `# ${name}\n\npython main.py\n`;
      } else if (a.template === 'react-component') {
        const comp = name.split('-').map((s) => s.charAt(0).toUpperCase() + s.slice(1)).join('');
        files[`${comp}.tsx`] = `import React from 'react';\n\nexport interface ${comp}Props {\n  title?: string;\n}\n\nexport function ${comp}({ title = '${comp}' }: ${comp}Props) {\n  return (\n    <div className="${name}">\n      <h2>{title}</h2>\n    </div>\n  );\n}\n`;
        files[`${name}.css`] = `.${name}{display:flex;flex-direction:column;gap:8px;}\n`;
      } else {
        files['package.json'] = JSON.stringify({ name, version: '1.0.0', type: 'module', bin: { [name]: 'cli.js' } }, null, 2);
        files['cli.js'] = `#!/usr/bin/env node\nconst [arg] = process.argv.slice(2);\nconsole.log('${name}', arg ?? 'ready');\n`;
        files['README.md'] = `# ${name}\n\nnode cli.js\n`;
      }
      for (const [rel, content] of Object.entries(files)) {
        const target = path.join(dir, rel);
        await ensureDir(path.dirname(target));
        if (await pathExists(target)) continue;
        await fsp.writeFile(target, content, 'utf8');
      }
      return { created: Object.keys(files), directory: dir, template: a.template };
    },
  }),
  defineTool({
    name: 'code_install_deps', category: 'Code', risk: 'danger',
    description: 'Install npm or pip dependencies into a project directory.',
    params: S({
      directory: pStr('Project directory'),
      packages: { type: 'array', items: { type: 'string' }, description: 'Package names' },
      manager: pStr('npm | pnpm | yarn | pip'),
      dev: pBool('Install as dev dependency (npm family).'),
    }, ['directory', 'packages']),
    async run(a, ctx) {
      if (!ctx.allowShell) throw new Error('Package installs are disabled in Settings → Tools.');
      const dir = ctx.resolvePath(a.directory);
      const manager = a.manager || 'npm';
      const args = manager === 'pip'
        ? ['install', ...(a.packages || [])]
        : ['install', ...(a.dev ? ['-D'] : []), ...(a.packages || [])];
      const bin = manager === 'pip' ? (process.platform === 'win32' ? 'pip' : 'pip3') : manager;
      const res = await runProcess(bin, args, { cwd: dir, timeoutMs: 600000, shell: process.platform === 'win32' });
      return res;
    },
  }),
  defineTool({
    name: 'code_run_tests', category: 'Code', risk: 'danger',
    description: 'Detect and run the project test suite, returning output and pass/fail.',
    params: S({ directory: pStr('Project root'), command: pStr('Override command') }),
    async run(a, ctx) {
      const dir = ctx.resolvePath(a.directory || '.');
      let command = a.command;
      if (!command) {
        if (await pathExists(path.join(dir, 'package.json'))) {
          const pkg = JSON.parse(await fsp.readFile(path.join(dir, 'package.json'), 'utf8'));
          if (pkg.scripts?.test) command = 'npm test -- --run';
          else if (await pathExists(path.join(dir, 'vitest.config.ts'))) command = 'npx vitest run';
        }
        if (!command && await pathExists(path.join(dir, 'pytest.ini'))) command = 'pytest -q';
        if (!command) command = 'echo "No test suite detected"';
      }
      const isWin = process.platform === 'win32';
      const res = await runProcess(isWin ? windowsPowerShell() : '/bin/sh', isWin ? ['-NoProfile', '-Command', command] : ['-c', command], {
        cwd: dir, timeoutMs: 600000,
      });
      return { ...res, command, passed: res.code === 0 };
    },
  }),
  defineTool({
    name: 'code_detect_runtimes', category: 'Code', risk: 'safe',
    description: 'Detect installed runtimes and tool versions: node, npm, python, git, cargo, go, docker, ffmpeg.',
    params: S({}),
    async run() {
      const checks = [
        ['node', ['--version']], ['npm', ['--version']], ['git', ['--version']],
        ['python', ['--version']], ['python3', ['--version']], ['cargo', ['--version']],
        ['go', ['version']], ['docker', ['--version']], ['ffmpeg', ['-version']],
      ];
      const out: Record<string, string> = {};
      for (const [bin, args] of checks) {
        const res = await runProcess(bin as string, args as string[], { timeoutMs: 8000 });
        if (res.code === 0) out[bin as string] = (res.stdout || res.stderr).split('\n')[0].trim();
      }
      return { runtimes: out, platform: process.platform, arch: process.arch, node: process.versions.node };
    },
  }),
  defineTool({
    name: 'code_bundle_js', category: 'Code', risk: 'write',
    description: 'Bundle a JavaScript/TypeScript entry point into a single file using esbuild when available.',
    params: S({ entry: pStr('Entry file'), outfile: pStr('Output file'), minify: pBool('Minify output') }, ['entry', 'outfile']),
    async run(a, ctx) {
      const entry = ctx.resolvePath(a.entry);
      const out = ctx.resolvePath(a.outfile);
      const res = await runProcess('npx', ['--yes', 'esbuild', entry, '--bundle', '--platform=browser', `--outfile=${out}`, ...(a.minify ? ['--minify'] : [])], {
        cwd: ctx.workspace, timeoutMs: 180000, shell: process.platform === 'win32',
      });
      if (res.code !== 0) throw new Error(`esbuild failed: ${res.stderr.slice(0, 800)}`);
      const st = await fsp.stat(out);
      return { outfile: out, bytes: st.size, human: humanBytes(st.size) };
    },
  }),
];

const EXTS: Record<string, string> = {
  '.ts': 'TypeScript', '.tsx': 'TypeScript', '.js': 'JavaScript', '.jsx': 'JavaScript',
  '.py': 'Python', '.go': 'Go', '.rs': 'Rust', '.java': 'Java', '.c': 'C', '.cpp': 'C++',
  '.cs': 'C#', '.rb': 'Ruby', '.php': 'PHP', '.swift': 'Swift', '.kt': 'Kotlin',
  '.css': 'CSS', '.scss': 'SCSS', '.html': 'HTML', '.md': 'Markdown', '.json': 'JSON',
  '.yml': 'YAML', '.yaml': 'YAML', '.sh': 'Shell', '.sql': 'SQL',
};
