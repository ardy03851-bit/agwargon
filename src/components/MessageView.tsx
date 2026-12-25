import { useEffect, useRef } from 'react';
import type { ChatMessage } from '../../shared/types';
import { clockTime, cx } from '../lib/api';
import { renderMarkdown } from '../lib/markdown';
import { Icon } from '../lib/icons';
import { useStore } from '../store/useStore';
import { CopyButton, ThinkingPanel, ToolCallCard, ToolList } from './ToolCallCard';
import { SculptedAvatar } from './Sculpted';

export function MessageView({ message, isLast }: { message: ChatMessage; isLast: boolean }) {
  const streaming = useStore((s) => s.streaming);
  const retryLast = useStore((s) => s.retryLast);
  const bodyRef = useRef<HTMLDivElement>(null);
  const live = streaming.active && streaming.messageId === message.id;
  const isUser = message.role === 'user';
  const calls = message.toolCalls || [];
  const callById = new Map(calls.map((call) => [call.id, call]));
  const blocks = message.blocks?.length ? message.blocks : null;
  const blockCallIds = new Set((blocks || []).filter((block) => block.kind === 'tool').map((block) => block.callId));
  const orphanCalls = calls.filter((call) => !blockCallIds.has(call.id));
  const status = isUser
    ? null
    : message.error
      ? { tone: 'error', label: 'Failed' }
      : message.stopped
        ? { tone: 'stopped', label: 'Stopped' }
        : live
          ? { tone: 'working', label: streaming.label || 'Working' }
          : (message.content.trim() || message.reasoning?.trim() || calls.length)
            ? { tone: 'done', label: 'Done' }
            : null;
  const completed = !isUser && !live && !message.error && !message.stopped && calls.length > 0;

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
          {status && (
            <span className={cx('msg-status', status.tone)}>
              <i />
              {status.label}
            </span>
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
              live={live && !message.content && !calls.length}
              durationMs={message.durationMs}
            />
          )}

          {isUser
            ? <div style={{ whiteSpace: 'pre-wrap' }}>{message.content}</div>
            : blocks
              ? (
                <div className="msg-flow">
                  {blocks.map((block) => {
                    if (block.kind === 'tool') {
                      const call = callById.get(block.callId);
                      return call ? (
                        <div className="msg-tool-block" key={block.id}>
                          <ToolCallCard call={call} />
                        </div>
                      ) : null;
                    }
                    return block.text.trim() ? (
                      <div
                        className="md msg-text-block"
                        key={block.id}
                        dangerouslySetInnerHTML={{ __html: renderMarkdown(block.text) }}
                      />
                    ) : null;
                  })}
                  {orphanCalls.length > 0 && <ToolList calls={orphanCalls} />}
                  {live && <div className="msg-live-tail"><span className="thinking-dots"><i /><i /><i /></span></div>}
                </div>
              )
              : (
                <>
                  {calls.length > 0 && <ToolList calls={calls} />}
                  {html
                    ? <div className="md" dangerouslySetInnerHTML={{ __html: html }} />
                    : live && <span className="thinking-dots"><i /><i /><i /></span>}
                  {live && <span className="caret" />}
                </>
              )}

          {completed && (
            <div className="msg-finish">
              <Icon name="check" size={11} />
              <span>Completed</span>
              <span className="mf-dot" />
              <span>{calls.length} {calls.length === 1 ? 'action' : 'actions'}</span>
              {message.durationMs ? <><span className="mf-dot" /><span>{(message.durationMs / 1000).toFixed(1)}s</span></> : null}
            </div>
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
