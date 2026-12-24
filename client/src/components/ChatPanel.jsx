import React, { useEffect, useRef, useState } from 'react';
import { Send, ShieldAlert, MessageSquare } from 'lucide-react';
import { apiRequest } from '../api.js';

const QUICK_REACTIONS = ['What a shot!', 'BOOM! SIX!', 'Big wicket coming!', 'Go India!'];

export default function ChatPanel({ matchId, user, messages, onMessageSent, onRequireAuth }) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const endRef = useRef(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages?.length]);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const t = setTimeout(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  async function sendMessage(rawText) {
    const content = rawText.trim();
    if (!content) return;
    if (!user) {
      onRequireAuth?.();
      return;
    }

    setSending(true);
    setError('');
    try {
      const res = await apiRequest(`/api/matches/${matchId}/chat`, {
        method: 'POST',
        body: { text: content }
      });
      setText('');
      onMessageSent?.(res.message);
    } catch (err) {
      if (err.status === 429) {
        const retry = err.data?.retryAfterSec || 5;
        setCooldown(retry);
      }
      setError(err.message);
    } finally {
      setSending(false);
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
      <div className="chips-row" aria-label="Quick chat reactions">
        {QUICK_REACTIONS.map((r) => (
          <button
            key={r}
            type="button"
            className="chip"
            disabled={sending || cooldown > 0}
            onClick={() => sendMessage(r)}
          >
            {r}
          </button>
        ))}
      </div>

      <div className="messages-scroll" role="log" aria-live="polite" aria-label="Fan chat messages">
        {!messages || messages.length === 0 ? (
          <div className="state-box" style={{ padding: '24px 12px' }}>
            <MessageSquare size={20} color="var(--text-dim)" />
            <span>No fan chat yet. Say hello to the stadium!</span>
          </div>
        ) : (
          messages.map((m) => (
            <div key={m.id} className={`chat-bubble ${user?.id === m.userId ? 'mine' : ''}`}>
              <div className="chat-author">
                <strong>
                  {m.userName}
                  {m.userRole === 'admin' ? ' · Admin' : ''}
                </strong>
                <span>{new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
              </div>
              <div>{m.text}</div>
            </div>
          ))
        )}
        <div ref={endRef} />
      </div>

      {error && (
        <div className="banner error" style={{ margin: '0 12px 8px' }} role="alert">
          <ShieldAlert size={15} style={{ flexShrink: 0 }} />
          <span>{error}</span>
        </div>
      )}

      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          sendMessage(text);
        }}
      >
        <label htmlFor="chat-input" className="sr-only">
          Send a chat message
        </label>
        <input
          id="chat-input"
          className="input"
          type="text"
          maxLength={300}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={
            !user
              ? 'Sign in to join fan chat...'
              : cooldown > 0
              ? `Slow down... wait ${cooldown}s`
              : 'Cheer your team (AI moderated)...'
          }
          disabled={sending || cooldown > 0}
        />
        <button className="btn-primary" type="submit" disabled={sending || cooldown > 0 || (Boolean(user) && !text.trim())}>
          <Send size={15} aria-hidden="true" />
          <span className="sr-only">Send</span>
        </button>
      </form>
    </div>
  );
}
