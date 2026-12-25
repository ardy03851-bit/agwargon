import { useEffect, useRef } from 'react';
import type { ChatMessage } from '../../shared/types';
import { clockTime, cx } from '../lib/api';
import { renderMarkdown } from '../lib/markdown';
import { Icon } from '../lib/icons';
import { useStore } from '../store/useStore';
import { CopyButton, ThinkingPanel, ToolList } from './ToolCallCard';
import { SculptedAvatar } from './Sculpted';

export function MessageView({ message, isLast }: { message: ChatMessage; isLast: boolean }) {
  const streaming = useStore((s) => s.streaming);
  const retryLast = useStore((s) => s.retryLast);
  const bodyRef = useRef<HTMLDivElement>(null);
  const live = streaming.active && streaming.messageId === message.id;
  const isUser = message.role === 'user';

  useEffect(() => {
    if (live && bodyRef.current) {
      const el = bodyRef.current;
      const nearBottom = el.getBoundingClientRect().bottom < window.innerHeight + 240;
      if (nearBottom) el.scrollIntoView({ block: 'end', behavior: 'smooth' });
    }
  }, [message.content, live]);

  const html = isUser ? null : renderMarkdown(message.content || '');

  return (
    <div className={cx('msg', isUser ? 'user' : 'assistant')} data-id={message.id}>
      <div className="msg-avatar">
        <SculptedAvatar
          size={38}
          preset={isUser ? 'orbit' : 'core'}
          seed={isUser ? 1 : 0}
          state={isUser ? 'idle' : live ? 'streaming' : message.error ? 'error' : 'done'}
          label={isUser ? 'You' : 'AGwargon'}
        />
      </div>
      <div className="msg-main">
        <div className="msg-head">
          <span className={cx('msg-role', !isUser && 'assistant')}>{isUser ? 'Ardy' : 'AGwargon'}</span>
          {message.modelLabel && !isUser && (
            <span className="msg-time" style={{ opacity: 0.9 }}>{message.modelLabel}</span>
          )}
          <span className="msg-time">{clockTime(message.createdAt)}</span>
          {message.superMode && <span className="msg-time" style={{ color: '#b8a2ff' }}>SUPER</span>}
          {message.thoughtLevel && !isUser && (
            <span className="msg-time" style={{ color: 'var(--text-4)' }}>{message.thoughtLevel}</span>
          )}
          <div className="msg-head-right">
            <div className="msg-actions">
              <CopyButton text={message.content} />
              {!isUser && isLast && !streaming.active && (
                <button className="msg-act" title="Retry" onClick={() => void retryLast()}>
                  <Icon name="refresh" size={12} />
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="msg-body" ref={bodyRef}>
          {message.reasoning && (
            <ThinkingPanel
              text={message.reasoning}
              live={live && !message.content && !message.toolCalls?.length}
              durationMs={message.durationMs}
            />
          )}
          {message.toolCalls && message.toolCalls.length > 0 && <ToolList calls={message.toolCalls} />}

          {isUser
            ? <div style={{ whiteSpace: 'pre-wrap' }}>{message.content}</div>
            : (
              <>
                {html
                  ? <div className="md" dangerouslySetInnerHTML={{ __html: html }} />
                  : live && <span className="thinking-dots"><i /><i /><i /></span>}
                {live && <span className="caret" />}
              </>
            )}

          {message.error && <div className="inline-error"><Icon name="alert" size={12} />{message.error}</div>}
          {message.stopped && <div className="inline-error" style={{ color: 'var(--text-4)' }}>Stopped</div>}
          {message.usage?.totalTokens ? (
            <div className="msg-time" style={{ marginTop: 8, letterSpacing: '.05em' }}>
              {message.usage.promptTokens ?? 0} in · {message.usage.completionTokens ?? 0} out
              {message.durationMs ? ` · ${(message.durationMs / 1000).toFixed(1)}s` : ''}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
