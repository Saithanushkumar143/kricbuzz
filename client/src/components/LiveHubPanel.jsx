import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, BellOff, MessageCircleQuestion, Radio, Send, ShieldAlert } from 'lucide-react';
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
  live: { statusText: 'Live', dotColor: 'var(--coral)', pulse: true },
  replaying: { statusText: 'Syncing', dotColor: 'var(--amber)', pulse: false },
  reconnecting: { statusText: 'Reconnecting', dotColor: 'var(--amber)', pulse: false },
  offline: { statusText: 'Offline', dotColor: 'var(--text-dim)', pulse: false },
  connecting: { statusText: 'Connecting', dotColor: 'var(--text-dim)', pulse: false }
};

const AVATAR_TONES = [
  { bg: '#12362a', fg: '#3eeab8' },
  { bg: '#3b2e0e', fg: '#fbcf58' },
  { bg: '#113038', fg: '#5eead4' },
  { bg: '#3a1f1c', fg: '#fca5a5' },
  { bg: '#1e2c36', fg: '#93c5fd' },
  { bg: '#2c2516', fg: '#fcd34d' }
];

function getAvatarTone(name) {
  const s = String(name || '');
  let hash = 0;
  for (let i = 0; i < s.length; i += 1) {
    hash = (hash * 31 + s.charCodeAt(i)) >>> 0;
  }
  return AVATAR_TONES[hash % AVATAR_TONES.length];
}

function getInitials(name) {
  const parts = String(name || 'Fan').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'F';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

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
  maxMessages = 500,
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
  const idCounter = useRef(1);
  const prevMatchIdRef = useRef(matchId);
  const connection = CONNECTION_LABELS[socket?.status] || CONNECTION_LABELS.connecting;
  const commentCount = messages?.length || 0;
  const fillPct = Math.min(100, Math.round((commentCount / Math.max(1, maxMessages)) * 100));

  useEffect(() => {
    if (prevMatchIdRef.current !== matchId) {
      prevMatchIdRef.current = matchId;
      setError('');
      setErrorKind('');
      setCooldown(0);
      setBubbles([]);
      setCounts({});
    }
  }, [matchId]);

  const spawnBubble = useCallback((emoji, isRemote = false) => {
    const id = `${Date.now()}-${idCounter.current++}`;
    const rightPct = isRemote ? 8 + Math.random() * 24 : 6 + Math.random() * 18;
    const driftA = `${Math.round(-16 + Math.random() * 32)}px`;
    const driftB = `${Math.round(-20 + Math.random() * 40)}px`;
    const dur = `${(2.0 + Math.random() * 0.9).toFixed(2)}s`;

    setBubbles((prev) => [...prev.slice(-26), { id, emoji, rightPct, driftA, driftB, dur }]);
    setCounts((prev) => ({ ...prev, [emoji]: (prev[emoji] || 0) + 1 }));

    window.setTimeout(() => {
      setBubbles((prev) => prev.filter((b) => b.id !== id));
    }, 3100);
  }, []);

  useEffect(() => {
    if (incomingReaction?.emoji) {
      spawnBubble(incomingReaction.emoji, true);
    }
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

  const displayedError =
    errorKind === 'rate_limit' && cooldown > 0
      ? `Too many messages at once. Wait ${cooldown}s to post again.`
      : error;

  return (
    <section className="hub-shell" aria-label="Fan Hub live lounge">
      <header className="hub-header">
        <div className="hub-header-top">
          <div className="hub-title-group">
            <div className="hub-title-row">
              <h2 className="hub-title">Fan Hub</h2>
              <span
                className="hub-status-pill"
                role="status"
                style={{
                  color: connection.pulse ? 'var(--coral)' : 'var(--text-muted)',
                  borderColor: connection.pulse ? 'rgba(255, 92, 92, 0.35)' : 'var(--border-strong)',
                  background: connection.pulse ? 'var(--coral-bg)' : 'var(--bg-deep)'
                }}
              >
                <span
                  className="crex-live-dot"
                  aria-hidden="true"
                  style={{
                    background: connection.dotColor,
                    animation: connection.pulse ? undefined : 'none'
                  }}
                />
                {connection.statusText}
              </span>
            </div>
            <p className="hub-subtitle">Open watchparty &middot; max 5 comments / 10s</p>
          </div>

          <div className="hub-header-actions">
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
            <button type="button" className="btn-secondary hub-qa-btn" onClick={onOpenAsk}>
              <MessageCircleQuestion size={14} aria-hidden="true" />
              <span>Match Q&A</span>
            </button>
          </div>
        </div>

        <div className="hub-capacity-row">
          <div
            className="hub-capacity-track"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={maxMessages}
            aria-valuenow={commentCount}
            aria-label={`Hub room capacity ${commentCount} of ${maxMessages} comments`}
          >
            <span className="hub-capacity-fill" style={{ width: `${fillPct}%` }} />
          </div>
          <span className="hub-capacity-label tabular">
            {commentCount}/{maxMessages}
          </span>
        </div>
      </header>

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

        <div className="hub-comments-scroll" role="log" aria-label="Fan Hub live comments">
          {!messages || messages.length === 0 ? (
            <div className="hub-empty">
              <span className="hub-empty-icon" aria-hidden="true">
                <Radio size={20} color="var(--sky)" />
              </span>
              <strong>Quiet in the stands</strong>
              <span>Start a thread about today&apos;s cricket or send a reaction below.</span>
            </div>
          ) : (
            messages.map((m) => {
              const isMine = user?.id === m.userId;
              const tone = getAvatarTone(m.userName);
              return (
                <article key={m.id} className={`hub-msg-row ${isMine ? 'mine' : ''}`}>
                  {!isMine && (
                    <span
                      className="hub-avatar"
                      aria-hidden="true"
                      style={{ background: tone.bg, color: tone.fg }}
                    >
                      {getInitials(m.userName)}
                    </span>
                  )}
                  <div className={`hub-comment ${isMine ? 'mine' : ''}`}>
                    <div className="hub-msg-meta">
                      <span className="hub-msg-author">
                        {m.userName}
                        {m.userRole === 'admin' && <span className="hub-admin-tag">Admin</span>}
                      </span>
                      <time className="hub-msg-time tabular" dateTime={m.createdAt}>
                        {new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </time>
                    </div>
                    <div className="hub-msg-text">{m.text}</div>
                  </div>
                </article>
              );
            })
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
              className={`hub-react-btn ${total > 0 ? 'active' : ''}`}
              onClick={() => handleReact(emoji)}
              aria-label={total > 0 ? `Send ${label} reaction, ${total} total` : `Send ${label} reaction`}
            >
              <span aria-hidden="true">{emoji}</span>
              {total > 0 && (
                <span className="hub-react-badge tabular" aria-hidden="true">
                  {total > 99 ? '99+' : total}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {displayedError && (
        <div id="hub-chat-error" className="banner error hub-error" role="alert">
          <ShieldAlert size={15} style={{ flexShrink: 0 }} aria-hidden="true" />
          <span>{displayedError}</span>
        </div>
      )}

      <form className="hub-composer" onSubmit={handleSend}>
        <div className="hub-input-wrap">
          <label htmlFor="hub-comment-input" className="sr-only">Write a comment in Fan Hub</label>
          <input
            id="hub-comment-input"
            className="hub-input"
            type="text"
            maxLength={300}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={
              !user
                ? 'Sign in to join Fan Hub'
                : cooldown > 0
                ? `Wait ${cooldown}s to post again`
                : 'Share a take with the crowd...'
            }
            aria-invalid={Boolean(displayedError)}
            aria-describedby={displayedError ? 'hub-chat-error' : undefined}
            disabled={sending || cooldown > 0}
          />
          {text.length >= 200 && (
            <span className="hub-char-count tabular" aria-live="polite">
              {text.length}/300
            </span>
          )}
        </div>
        <button
          className="btn-primary hub-send-btn"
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
