import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, BellOff, MessageCircleQuestion, MessageSquare, Send, ShieldAlert } from 'lucide-react';
import { apiRequest } from '../api.js';

const REACTIONS = [
  { emoji: '🔥', label: 'Fire' },
  { emoji: '🏏', label: 'Cricket bat' },
  { emoji: '💯', label: 'Hundred' },
  { emoji: '🎉', label: 'Celebrate' },
  { emoji: '😮', label: 'Whoa' },
  { emoji: '👏', label: 'Applause' },
  { emoji: '❤️', label: 'Love' },
  { emoji: '🙌', label: 'Hands up' }
];

const CONNECTION_LABELS = {
  live: { text: 'Live Hub', statusText: 'Live', dotColor: 'var(--coral)', pulse: true },
  replaying: { text: 'Live Hub', statusText: 'Syncing', dotColor: 'var(--amber)', pulse: false },
  reconnecting: { text: 'Live Hub', statusText: 'Reconnecting', dotColor: 'var(--amber)', pulse: false },
  offline: { text: 'Live Hub', statusText: 'Offline', dotColor: 'var(--text-dim)', pulse: false },
  connecting: { text: 'Live Hub', statusText: 'Connecting', dotColor: 'var(--text-dim)', pulse: false }
};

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
    message: err?.message || 'Could not post comment. Try again.'
  };
}

function getScrollBehavior() {
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    return 'auto';
  }
  return 'smooth';
}

export default function LiveHubPanel({
  matchId,
  user,
  messages,
  onMessageSent,
  onRequireAuth,
  socket,
  incomingReaction,
  pushAlerts,
  onOpenAsk
}) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [errorKind, setErrorKind] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [bubbles, setBubbles] = useState([]);
  const [counts, setCounts] = useState({});
  const endRef = useRef(null);
  const lastHandledReactionId = useRef('');

  const connection = CONNECTION_LABELS[socket?.status] || CONNECTION_LABELS.connecting;
  const commentCount = messages?.length || 0;

  const spawnBubble = useCallback((emoji, isRemote = false) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const rightPct = isRemote ? 8 + Math.random() * 52 : 6 + Math.random() * 34;
    const driftA = `${Math.round((Math.random() - 0.5) * 34)}px`;
    const driftB = `${Math.round((Math.random() - 0.5) * 44)}px`;
    const dur = `${(2.0 + Math.random() * 0.75).toFixed(2)}s`;

    setBubbles((prev) => [...prev.slice(-28), { id, emoji, rightPct, driftA, driftB, dur }]);
    setCounts((prev) => ({ ...prev, [emoji]: (prev[emoji] || 0) + 1 }));

    window.setTimeout(() => {
      setBubbles((prev) => prev.filter((b) => b.id !== id));
    }, 2800);
  }, []);

  useEffect(() => {
    setError('');
    setErrorKind('');
    setCooldown(0);
    setBubbles([]);
    setCounts({});
  }, [matchId]);

  useEffect(() => {
    if (!incomingReaction?.id || incomingReaction.id === lastHandledReactionId.current) return;
    lastHandledReactionId.current = incomingReaction.id;
    spawnBubble(incomingReaction.emoji, true);
  }, [incomingReaction, spawnBubble]);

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

  function handleReact(emoji) {
    spawnBubble(emoji, false);
    apiRequest(`/api/matches/${encodeURIComponent(matchId)}/reaction`, {
      method: 'POST',
      body: { emoji }
    }).catch(() => {});
  }

  async function handleSend(e) {
    e.preventDefault();
    const content = text.trim();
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
    <section className="hub-shell" aria-label="Live Hub comments and reactions">
      <div className="hub-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
          <span
            className="crex-live-text"
            role="status"
            style={{ color: connection.pulse ? 'var(--coral)' : 'var(--text-soft)' }}
          >
            <span
              className="crex-live-dot"
              aria-hidden="true"
              style={{
                background: connection.dotColor,
                animation: connection.pulse ? undefined : 'none'
              }}
            />
            {connection.text}
            {socket?.status && socket.status !== 'live' && (
              <span style={{ fontSize: '0.72rem', fontWeight: 600, color: 'var(--text-muted)' }}>
                {connection.statusText}
              </span>
            )}
          </span>
          <span className="source-badge tabular" aria-label={`${commentCount} of 200 comments`}>
            {commentCount}/200 comments
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          {pushAlerts?.supported && (
            <button
              type="button"
              className={`crex-icon-btn ${pushAlerts.enabled ? 'active' : ''}`}
              onClick={() => pushAlerts.toggle()}
              aria-pressed={Boolean(pushAlerts.enabled)}
              aria-label={pushAlerts.enabled ? 'Turn off wicket alerts' : 'Turn on wicket alerts'}
              title={pushAlerts.enabled ? 'Turn off wicket alerts' : 'Turn on wicket alerts'}
            >
              {pushAlerts.enabled ? <Bell size={14} aria-hidden="true" /> : <BellOff size={14} aria-hidden="true" />}
            </button>
          )}
          <button
            type="button"
            className="btn-secondary"
            style={{ minHeight: 36, fontSize: '0.78rem', padding: '0 12px' }}
            onClick={onOpenAsk}
          >
            <MessageCircleQuestion size={14} aria-hidden="true" /> Match Q&A
          </button>
        </div>
      </div>

      <div className="hub-stage">
        <div className="hub-bubbles-layer" aria-hidden="true">
          {bubbles.map((b) => (
            <span
              key={b.id}
              className="hub-bubble"
              style={{
                right: `${b.rightPct}%`,
                '--drift-a': b.driftA,
                '--drift-b': b.driftB,
                '--dur': b.dur
              }}
            >
              {b.emoji}
            </span>
          ))}
        </div>

        <div className="hub-comments-scroll" role="log" aria-label="Live comments">
          {!messages || messages.length === 0 ? (
            <div className="state-box" style={{ margin: 'auto' }}>
              <MessageSquare size={22} color="var(--text-dim)" aria-hidden="true" />
              <span>No comments yet. Say hello or tap a reaction below.</span>
            </div>
          ) : (
            messages.map((m) => (
              <div key={m.id} className={`hub-comment ${user?.id === m.userId ? 'mine' : ''}`}>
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
      </div>

      <div className="hub-reactions-bar" role="group" aria-label="Quick reactions">
        {REACTIONS.map(({ emoji, label }) => {
          const total = counts[emoji] || 0;
          return (
            <button
              key={emoji}
              type="button"
              className="hub-react-btn"
              onClick={() => handleReact(emoji)}
              aria-label={total > 0 ? `Send ${label} reaction, ${total} total` : `Send ${label} reaction`}
            >
              <span aria-hidden="true">{emoji}</span>
              {total > 0 && <span className="hub-react-count tabular" aria-hidden="true">{total}</span>}
            </button>
          );
        })}
      </div>

      {displayedError && (
        <div id="hub-chat-error" className="banner error" style={{ margin: '8px 12px 0' }} role="alert">
          <ShieldAlert size={15} style={{ flexShrink: 0 }} aria-hidden="true" />
          <span>{displayedError}</span>
        </div>
      )}

      <form className="composer" onSubmit={handleSend}>
        <label htmlFor="hub-comment-input" className="sr-only">Write a comment</label>
        <input
          id="hub-comment-input"
          className="input"
          type="text"
          maxLength={300}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={
            !user
              ? 'Sign in to post a comment'
              : cooldown > 0
              ? `Wait ${cooldown}s to post again`
              : 'Write a comment'
          }
          aria-invalid={Boolean(displayedError)}
          aria-describedby={displayedError ? 'hub-chat-error' : undefined}
          disabled={sending || cooldown > 0}
        />
        <button
          className="btn-primary"
          type="submit"
          disabled={sending || cooldown > 0 || (Boolean(user) && !text.trim())}
        >
          <Send size={15} aria-hidden="true" />
          <span className="sr-only">{sending ? 'Sending comment' : 'Post comment'}</span>
        </button>
      </form>
    </section>
  );
}
