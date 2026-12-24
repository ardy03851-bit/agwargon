import { build } from 'esbuild';
import { cp, mkdir } from 'node:fs/promises';

const shared = {
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  sourcemap: false,
  minify: false,
  external: ['electron', 'jszip', 'tar', 'pdf-lib', 'docx', 'exceljs', 'marked'],
  logLevel: 'info',
};

await build({
  ...shared,
  entryPoints: ['electron/main.ts'],
  outfile: 'dist-electron/main.js',
});

await build({
  ...shared,
  entryPoints: ['electron/preload.ts'],
  outfile: 'dist-electron/preload.js',
});

await mkdir('dist-electron', { recursive: true });
await cp('electron/assets', 'dist-electron/assets', { recursive: true }).catch(() => {});
console.log('main process built');
