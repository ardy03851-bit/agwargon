import { useEffect, useRef } from 'react';
import { relativeTime } from '../lib/api';
import { Icon } from '../lib/icons';
import { useStore } from '../store/useStore';
import { MessageView } from './MessageView';

export function ChatThread() {
  const chat = useStore((s) => s.chat);
  const streaming = useStore((s) => s.streaming);
  const renameChat = useStore((s) => s.renameChat);
  const scrollRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  const last = chat?.messages[chat.messages.length - 1];

  useEffect(() => {
    if (!chat) return;
    const scroller = scrollRef.current?.closest('.view-scroll') as HTMLElement | null;
    if (!scroller) return;
    const near = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 460;
    if (!near) return;
    // Animating on every streamed token queues dozens of scroll animations and
    // stutters; follow instantly while text arrives, glide when it settles.
    scroller.scrollTo({ top: scroller.scrollHeight, behavior: streaming.active ? 'auto' : 'smooth' });
  }, [chat?.messages.length, last?.content, streaming.active]);

  if (!chat) return null;
  const tokens = chat.messages.reduce((sum, m) => sum + (m.usage?.totalTokens ?? 0), 0);

  return (
    <div className="thread" ref={scrollRef}>
      <div className="thread-head">
        <div style={{ minWidth: 0 }}>
          <div
            className="thread-title"
            title="Double-click to rename"
            onDoubleClick={() => {
              const next = window.prompt('Rename session', chat.title);
              if (next?.trim()) void renameChat(chat.id, next.trim());
            }}
          >
            {chat.title}
          </div>
          <div className="thread-sub">
            {chat.messages.filter((m) => m.role === 'user').length} {chat.messages.filter((m) => m.role === 'user').length === 1 ? 'turn' : 'turns'} · {tokens.toLocaleString()} tokens · {relativeTime(chat.updatedAt)}
          </div>
        </div>
        <div className="thread-head-actions">
          <button className="msg-act" title="Copy transcript" onClick={() => {
            const text = chat.messages.map((m) => `${m.role === 'user' ? 'Ardy' : 'AGwargon'}: ${m.content}`).join('\n\n');
            void navigator.clipboard.writeText(text);
          }}>
            <Icon name="copy" size={12} />
          </button>
        </div>
      </div>

      {chat.messages.filter((m) => !m.hidden).map((m, i, list) => (
        <MessageView key={m.id} message={m} isLast={i === list.length - 1} />
      ))}

      {streaming.active && streaming.label && (
        <div className="msg-time" style={{ padding: '0 0 12px 43px', letterSpacing: '.08em', textTransform: 'uppercase' }}>
          {streaming.label}
        </div>
      )}

      <div ref={bottomRef} style={{ height: 8 }} />
    </div>
  );
}
