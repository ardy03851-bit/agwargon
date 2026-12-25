import { describe, expect, it } from 'vitest';
import { appendTextBlock, appendToolBlocks } from '../src/lib/messageBlocks';

describe('message block ordering', () => {
  it('keeps text and tool activity in the order they happened', () => {
    let blocks = appendTextBlock([], 'First look. ', 'b1');
    blocks = appendTextBlock(blocks, 'Still first.', 'b2');
    blocks = appendToolBlocks(blocks, ['call-1', 'call-2'], (() => {
      let n = 0;
      return () => `t${++n}`;
    })());
    blocks = appendTextBlock(blocks, 'Final answer.', 'b3');

    expect(blocks.map((block) => block.kind)).toEqual(['text', 'tool', 'tool', 'text']);
    expect(blocks[0]).toMatchObject({ kind: 'text', text: 'First look. Still first.' });
    expect(blocks[3]).toMatchObject({ kind: 'text', text: 'Final answer.' });
  });
});
