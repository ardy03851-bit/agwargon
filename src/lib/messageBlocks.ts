import type { MessageBlock } from '../../shared/types';

/** Append a text delta, keeping adjacent text in one block so streamed chunks
 * never fragment the layout. */
export function appendTextBlock(blocks: MessageBlock[] | undefined, text: string, id: string): MessageBlock[] {
  const next = [...(blocks || [])];
  const last = next[next.length - 1];
  if (last?.kind === 'text') next[next.length - 1] = { ...last, text: last.text + text };
  else next.push({ id, kind: 'text', text });
  return next;
}

/** Append tool blocks in the exact order the agent requested them. */
export function appendToolBlocks(
  blocks: MessageBlock[] | undefined,
  callIds: string[],
  idFor: () => string,
): MessageBlock[] {
  return [...(blocks || []), ...callIds.map((callId) => ({ id: idFor(), kind: 'tool' as const, callId }))];
}
