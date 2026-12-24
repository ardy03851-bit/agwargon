import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import type { Chat } from '../../shared/types';

/**
 * Chat persistence. Each conversation is its own JSON file written atomically
 * on every save, plus a small index for fast sidebar listing. Nothing waits for
 * an app shutdown, so a crash or force-quit never loses work.
 */

export interface ChatSummary {
  id: string;
  title: string;
  updatedAt: number;
  createdAt: number;
  messageCount: number;
  preview: string;
  projectId?: string;
  pinned?: boolean;
  modelId?: string;
}

const dir = () => path.join(app.getPath('userData'), 'data', 'chats');
const indexPath = () => path.join(app.getPath('userData'), 'data', 'chats-index.json');

function ensure() {
  fs.mkdirSync(dir(), { recursive: true });
}

function writeAtomic(file: string, payload: string) {
  const tmp = `${file}.${process.pid}.tmp`;
  const fd = fs.openSync(tmp, 'w');
  try {
    fs.writeFileSync(fd, payload, 'utf8');
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmp, file);
}

function readIndex(): ChatSummary[] {
  try {
    const parsed = JSON.parse(fs.readFileSync(indexPath(), 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeIndex(entries: ChatSummary[]) {
  ensure();
  writeAtomic(indexPath(), JSON.stringify(entries));
}

function summarise(chat: Chat): ChatSummary {
  const firstUser = chat.messages.find((m) => m.role === 'user');
  const last = [...chat.messages].reverse().find((m) => m.content?.trim());
  return {
    id: chat.id,
    title: chat.title,
    updatedAt: chat.updatedAt,
    createdAt: chat.createdAt,
    messageCount: chat.messages.length,
    preview: (last?.content || firstUser?.content || '').replace(/\s+/g, ' ').slice(0, 140),
    projectId: chat.projectId,
    pinned: chat.pinned,
    modelId: chat.modelId,
  };
}

export const chats = {
  list(): ChatSummary[] {
    const entries = readIndex();
    // Reconcile in case a chat file exists without an index entry.
    if (!entries.length) {
      const rebuilt: ChatSummary[] = [];
      try {
        for (const file of fs.readdirSync(dir())) {
          if (!file.endsWith('.json')) continue;
          try {
            const chat = JSON.parse(fs.readFileSync(path.join(dir(), file), 'utf8')) as Chat;
            if (chat?.id) rebuilt.push(summarise(chat));
          } catch { /* skip corrupt file */ }
        }
      } catch { return []; }
      if (rebuilt.length) writeIndex(rebuilt);
      return rebuilt.sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt);
    }
    return entries.sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt);
  },

  get(id: string): Chat | null {
    try {
      const chat = JSON.parse(fs.readFileSync(path.join(dir(), `${id}.json`), 'utf8')) as Chat;
      return chat?.id ? chat : null;
    } catch {
      return null;
    }
  },

  save(chat: Chat): ChatSummary {
    if (!chat?.id) throw new Error('Chat must have an id');
    ensure();
    const clean: Chat = { ...chat, updatedAt: chat.updatedAt || Date.now() };
    writeAtomic(path.join(dir(), `${clean.id}.json`), JSON.stringify(clean));
    const index = readIndex().filter((c) => c.id !== clean.id);
    index.push(summarise(clean));
    writeIndex(index);
    return summarise(clean);
  },

  delete(id: string): boolean {
    try { fs.unlinkSync(path.join(dir(), `${id}.json`)); } catch { /* already gone */ }
    const index = readIndex().filter((c) => c.id !== id);
    writeIndex(index);
    return true;
  },

  clearAll(): number {
    let count = 0;
    try {
      for (const file of fs.readdirSync(dir())) {
        if (!file.endsWith('.json')) continue;
        try { fs.unlinkSync(path.join(dir(), file)); count++; } catch { /* ignore */ }
      }
    } catch { /* ignore */ }
    writeIndex([]);
    return count;
  },

  search(query: string): ChatSummary[] {
    const q = query.toLowerCase().trim();
    if (!q) return this.list();
    const out: ChatSummary[] = [];
    try {
      for (const file of fs.readdirSync(dir())) {
        if (!file.endsWith('.json')) continue;
        try {
          const raw = fs.readFileSync(path.join(dir(), file), 'utf8');
          if (!raw.toLowerCase().includes(q)) continue;
          const chat = JSON.parse(raw) as Chat;
          if (chat?.id) out.push(summarise(chat));
        } catch { /* skip */ }
      }
    } catch { /* ignore */ }
    return out.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 60);
  },

  exportAll(): Chat[] {
    const out: Chat[] = [];
    try {
      for (const file of fs.readdirSync(dir())) {
        if (!file.endsWith('.json')) continue;
        try {
          const chat = JSON.parse(fs.readFileSync(path.join(dir(), file), 'utf8')) as Chat;
          if (chat?.id) out.push(chat);
        } catch { /* skip */ }
      }
    } catch { /* ignore */ }
    return out;
  },
};
