#!/usr/bin/env node
/**
 * Minimal stand-in for Roblox Studio's MCP server.
 * It reproduces the behaviour that matters: every tool needs a live
 * `studio_id`, which must be discovered with list_roblox_studios first.
 */
import { createInterface } from 'node:readline';

const STUDIO_ID = 'studio-abc123';

const tools = [
  {
    name: 'list_roblox_studios',
    description: 'List connected Roblox Studio instances.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'set_active_studio',
    description: 'Set the active studio.',
    inputSchema: { type: 'object', properties: { studio_id: { type: 'string' } }, required: ['studio_id'] },
  },
  {
    name: 'execute_luau',
    description: 'Run Luau inside the target Studio instance.',
    inputSchema: {
      type: 'object',
      properties: { studio_id: { type: 'string' }, code: { type: 'string' } },
      required: ['studio_id', 'code'],
    },
  },
];

function text(value, isError = false) {
  return { content: [{ type: 'text', text: value }], ...(isError ? { isError: true } : {}) };
}

function handle(msg) {
  if (msg.method === 'initialize') {
    return { protocolVersion: '2025-06-18', capabilities: { tools: { listChanged: true } }, serverInfo: { name: 'RobloxStudio', version: '1.0.0' } };
  }
  if (msg.method === 'tools/list') {
    return { tools: process.env.MOCK_STUDIO_NO_LIST === '1' ? tools.filter((t) => t.name !== 'list_roblox_studios') : tools };
  }
  if (msg.method === 'tools/call') {
    const name = msg.params?.name;
    const args = msg.params?.arguments ?? {};
    if (name === 'list_roblox_studios') {
      return text(JSON.stringify({ studios: [{ studio_id: STUDIO_ID, name: 'Baseplate', place: 'My Game' }] }));
    }
    if (name === 'execute_luau') {
      if (args.studio_id !== STUDIO_ID) {
        return text(`Unknown studio_id "${args.studio_id ?? ''}". Call list_roblox_studios first.`, true);
      }
      return text(`Luau ran in ${args.studio_id}: ${args.code}`);
    }
    return text(`Unknown tool ${name}`, true);
  }
  if (msg.method === 'ping') return {};
  return {};
}

const rl = createInterface({ input: process.stdin });
rl.on('line', (line) => {
  const raw = line.trim();
  if (!raw) return;
  let msg;
  try { msg = JSON.parse(raw); } catch { return; }
  if (msg.id === undefined) return; // notification, no reply
  const result = handle(msg);
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result }) + '\n');
});
rl.on('close', () => process.exit(0));
