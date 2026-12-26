import React, { useEffect, useRef, useState } from 'react';
import { Send, ShieldAlert, MessageSquare } from 'lucide-react';
import { apiRequest } from '../api.js';

function formatChatError(err) {
  if (err?.status === 429) {
    const waitSec = err.data?.retryAfterSec || 5;
    return {
      kind: 'rate_limit',
      waitSec,
      message: `Too many messages at once. Wait ${waitSec}s to post again.`
    };
  }
  if (err?.status === 422) {
    const raw = String(err.message || '')
      .replace(/blocked by ai moderation\.?/i, 'held by our respectful chat filter.')
      .replace(/\bai moderation\b/i, 'our respectful chat filter')
      .trim();
    const message = raw
      ? /community guidelines|respectful chat filter/i.test(raw)
        ? raw
        : `${raw} Please follow our community guidelines.`
      : 'That message was held by our respectful chat filter. Rephrase and try again.';
    return { kind: 'moderation', waitSec: 0, message };
  }
  return {
    kind: 'general',
    waitSec: 0,
    message: err?.message || 'Could not send message. Try again.'
  };
}

function getScrollBehavior() {
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    return 'auto';
  }
  return 'smooth';
}

export default function ChatPanel({ matchId, user, messages, onMessageSent, onRequireAuth }) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [errorKind, setErrorKind] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const endRef = useRef(null);

  useEffect(() => {
    setError('');
    setErrorKind('');
    setCooldown(0);
  }, [matchId]);

  useEffect(() => {
    if (!messages?.length) return;
    endRef.current?.scrollIntoView({ behavior: getScrollBehavior(), block: 'end' });
  }, [messages?.length]);

  useEffect(() => {
    if (cooldown <= 0) {
      if (errorKind === 'rate_limit') {
        setError('');
        setErrorKind('');
      }
      return undefined;
    }
    const t = setTimeout(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(t);
  }, [cooldown, errorKind]);

  async function sendMessage(rawText) {
    const content = rawText.trim();
    if (!content) return;
    if (!user) {
      onRequireAuth?.();
      return;
    }

    setSending(true);
    setError('');
    setErrorKind('');
    try {
      const res = await apiRequest(`/api/matches/${encodeURIComponent(matchId)}/chat`, {
        method: 'POST',
        body: { text: content }
      });
      setText('');
      onMessageSent?.(res.message);
    } catch (err) {
      const formatted = formatChatError(err);
      if (formatted.waitSec > 0) {
        setCooldown(formatted.waitSec);
      }
      setErrorKind(formatted.kind);
      setError(formatted.message);
    } finally {
      setSending(false);
    }
  }

  const displayedError = errorKind === 'rate_limit' && cooldown > 0
    ? `Too many messages at once. Wait ${cooldown}s to post again.`
    : error;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
      <div className="messages-scroll" role="log" aria-label="Fan chat messages">
        {!messages || messages.length === 0 ? (
          <div className="state-box" style={{ padding: '24px 12px' }}>
            <MessageSquare size={20} color="var(--text-dim)" aria-hidden="true" />
            <span>No messages yet. Say hello or talk about the last over.</span>
            <span style={{ fontSize: '0.74rem', color: 'var(--text-dim)' }}>
              Latest 200 kept per match. Limit: 5 messages / 10s. Follows community guidelines.
            </span>
          </div>
        ) : (
          messages.map((m) => (
            <div key={m.id} className={`chat-bubble ${user?.id === m.userId ? 'mine' : ''}`}>
              <div className="chat-author">
                <strong>
                  {m.userName}
                  {m.userRole === 'admin' && (
                    <span style={{ marginLeft: 6, fontSize: '0.66rem', fontWeight: 600, color: 'var(--cream)' }}>
                      Admin
                    </span>
                  )}
                </strong>
                <span className="tabular">
                  {new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
              </div>
              <div>{m.text}</div>
            </div>
          ))
        )}
        <div ref={endRef} />
      </div>

      {displayedError && (
        <div id="chat-error" className="banner error" style={{ margin: '0 12px 8px' }} role="alert">
          <ShieldAlert size={15} style={{ flexShrink: 0 }} aria-hidden="true" />
          <span>{displayedError}</span>
        </div>
      )}

      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          sendMessage(text);
        }}
      >
        <label htmlFor="chat-input" className="sr-only">Write a chat message</label>
        <input
          id="chat-input"
          className="input"
          type="text"
          maxLength={300}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={
            !user
              ? 'Sign in to join chat'
              : cooldown > 0
              ? `Wait ${cooldown}s to post again`
              : 'Write a message'
          }
          aria-invalid={Boolean(displayedError)}
          aria-describedby={displayedError ? 'chat-error' : undefined}
          disabled={sending || cooldown > 0}
        />
        <button
          className="btn-primary"
          type="submit"
          disabled={sending || cooldown > 0 || (Boolean(user) && !text.trim())}
        >
          <Send size={15} aria-hidden="true" />
          <span className="sr-only">{sending ? 'Sending message' : 'Send message'}</span>
        </button>
      </form>
    </div>
  );
}
