import { spawn } from 'node:child_process';
import { createServer } from 'vite';
import { build } from 'esbuild';

const external = ['electron', 'jszip', 'tar', 'pdf-lib', 'docx', 'exceljs', 'marked'];

async function buildMain() {
  await build({
    bundle: true, platform: 'node', target: 'node20', format: 'cjs',
    entryPoints: ['electron/main.ts'], outfile: 'dist-electron/main.js',
    external, logLevel: 'error',
  });
  await build({
    bundle: true, platform: 'node', target: 'node20', format: 'cjs',
    entryPoints: ['electron/preload.ts'], outfile: 'dist-electron/preload.js',
    external, logLevel: 'error',
  });
}

await buildMain();
const server = await createServer({ server: { port: 5273, strictPort: true } });
await server.listen();

const child = spawn('npx', ['electron', '.'], {
  stdio: 'inherit',
  env: { ...process.env, ELECTRON_RENDERER_URL: 'http://localhost:5273', NODE_ENV: 'development' },
});
child.on('exit', async () => { await server.close(); process.exit(0); });
