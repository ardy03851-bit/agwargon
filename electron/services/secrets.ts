import { app, safeStorage } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

/**
 * API keys and secrets live encrypted with the OS keychain (DPAPI on Windows)
 * via Electron safeStorage. Nothing sensitive is ever written to settings.json
 * in plaintext when encryption is available.
 */
const file = () => path.join(app.getPath('userData'), 'data', 'vault.json');

type Vault = Record<string, string>;

function read(): Vault {
  try {
    const raw = fs.readFileSync(file(), 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function write(vault: Vault) {
  const dir = path.dirname(file());
  fs.mkdirSync(dir, { recursive: true });
  const tmp = `${file()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(vault), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmp, file());
}

function seal(value: string): string {
  if (safeStorage.isEncryptionAvailable()) {
    return 'enc:' + safeStorage.encryptString(value).toString('base64');
  }
  return 'plain:' + Buffer.from(value, 'utf8').toString('base64');
}

function unseal(value: string): string {
  try {
    if (value.startsWith('enc:')) {
      if (!safeStorage.isEncryptionAvailable()) return '';
      return safeStorage.decryptString(Buffer.from(value.slice(4), 'base64'));
    }
    if (value.startsWith('plain:')) return Buffer.from(value.slice(6), 'base64').toString('utf8');
  } catch {
    return '';
  }
  return '';
}

export const secrets = {
  get(key: string): string {
    const vault = read();
    const raw = vault[key];
    return raw ? unseal(raw) : '';
  },
  set(key: string, value: string) {
    const vault = read();
    if (!value) delete vault[key];
    else vault[key] = seal(value);
    write(vault);
  },
  has(key: string): boolean {
    return Boolean(read()[key]);
  },
  delete(key: string) {
    const vault = read();
    delete vault[key];
    write(vault);
  },
  /** Never expose stored values — only masked hints for the UI. */
  hint(key: string): string {
    const v = this.get(key);
    if (!v) return '';
    if (v.length <= 8) return '••••';
    return `${v.slice(0, 3)}…${v.slice(-4)}`;
  },
  /** Redact any secret material from strings before they leave the main process. */
  redact(text: string): string {
    const vault = read();
    let out = text;
    for (const raw of Object.values(vault)) {
      const val = unseal(raw);
      if (val && val.length > 6) out = out.split(val).join('••••redacted••••');
    }
    return out;
  },
};
