import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';

/**
 * Tiny durable JSON store. Every mutation is written atomically and immediately
 * (write temp -> fsync -> rename) so chats and settings survive a hard kill.
 */
export class JsonStore<T extends object> {
  readonly file: string;
  private data: T;
  private writeQueued = false;
  private writing: Promise<void> = Promise.resolve();
  readonly events = new EventEmitter();

  constructor(name: string, defaults: T) {
    const dir = path.join(app.getPath('userData'), 'data');
    fs.mkdirSync(dir, { recursive: true });
    this.file = path.join(dir, `${name}.json`);
    this.data = defaults;
    this.load(defaults);
  }

  private load(defaults: T) {
    try {
      const raw = fs.readFileSync(this.file, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        this.data = { ...defaults, ...parsed } as T;
      }
    } catch {
      this.data = defaults;
    }
  }

  get(): T {
    return this.data;
  }

  set(next: T) {
    this.data = next;
    this.schedule();
    this.events.emit('change', next);
  }

  /** Shallow merge at the top level. */
  patch(partial: Partial<T>) {
    this.data = { ...this.data, ...partial };
    this.schedule();
    this.events.emit('change', this.data);
    return this.data;
  }

  /** Mutate in place then persist synchronously-ish. */
  update(fn: (draft: T) => void) {
    fn(this.data);
    this.schedule();
    this.events.emit('change', this.data);
    return this.data;
  }

  private schedule() {
    if (this.writeQueued) return;
    this.writeQueued = true;
    setImmediate(() => {
      this.writeQueued = false;
      void this.flush();
    });
  }

  flush(): Promise<void> {
    this.writing = this.writing.then(async () => {
      const tmp = `${this.file}.${process.pid}.tmp`;
      const payload = JSON.stringify(this.data);
      try {
        const handle = await fs.promises.open(tmp, 'w');
        await handle.writeFile(payload, 'utf8');
        await handle.sync();
        await handle.close();
        await fs.promises.rename(tmp, this.file);
      } catch (err) {
        try { await fs.promises.unlink(tmp); } catch { /* noop */ }
        console.error('[store] write failed', this.file, err);
      }
    });
    return this.writing;
  }

  flushSync() {
    try {
      const tmp = `${this.file}.${process.pid}.sync.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.data), 'utf8');
      fs.renameSync(tmp, this.file);
    } catch (err) {
      console.error('[store] sync write failed', err);
    }
  }
}
