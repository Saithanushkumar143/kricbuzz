import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, Mic, MicOff, Send, MessageCircleQuestion, ShieldCheck } from 'lucide-react';
import { apiRequest } from '../api.js';
import { useVoiceAsk } from '../useVoiceAsk.js';

const QUICK_QUESTIONS = [
  'Who is batting right now?',
  'What is the run rate?',
  'Who is the top scorer?'
];

function getScrollBehavior() {
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    return 'auto';
  }
  return 'smooth';
}

export default function AskMatchPanel({ matchId, isReal = false }) {
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState([]);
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

  useEffect(() => {
    if (!items.length && !loading) return;
    endRef.current?.scrollIntoView({ behavior: getScrollBehavior(), block: 'end' });
  }, [items.length, loading]);

  async function askQuestion(rawQ) {
    const q = String(rawQ || '').trim();
    if (!q || !matchId || loading || cooldown > 0) return;

    setLoading(true);
    setError('');
    setErrorKind('');
    try {
      const endpoint = isReal ? `/api/world-matches/${matchId}/ask` : `/api/matches/${matchId}/ask`;
      const res = await apiRequest(endpoint, { method: 'POST', body: { question: q } });
      setQuestion('');
      setItems((prev) => [
        ...prev,
        { id: `${Date.now()}-${Math.random()}`, question: q, answer: res.answer, refused: Boolean(res.refused) }
      ]);
    } catch (err) {
      if (err?.status === 429) {
        const waitSec = err.data?.retryAfterSec || 5;
        setCooldown(waitSec);
        setErrorKind('rate_limit');
        setError(`Too many questions at once. Wait ${waitSec}s to ask again.`);
      } else {
        setErrorKind('general');
        setError(err.message || 'Could not check match data. Try again.');
      }
    } finally {
      setLoading(false);
    }
  }

  const voice = useVoiceAsk((transcript) => {
    setQuestion(transcript);
    askQuestion(transcript);
  });

  const activeError =
    errorKind === 'rate_limit' && cooldown > 0
      ? `Too many questions at once. Wait ${cooldown}s to ask again.`
      : error || voice.error;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
      <div className="messages-scroll" role="log" aria-label="Match Q&A answers">
        {items.length === 0 && !loading ? (
          <div className="state-box" style={{ padding: '24px 12px' }}>
            <MessageCircleQuestion size={22} color="var(--sky)" aria-hidden="true" />
            <span>Ask about the score, batters, bowlers, run rate, or last ball.</span>
            <span style={{ fontSize: '0.74rem', color: 'var(--text-dim)', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <ShieldCheck size={13} aria-hidden="true" /> Live match data. Limit: 5 questions / 10s.
            </span>
            <div className="chips-row" style={{ justifyContent: 'center', padding: '6px 0 0' }}>
              {QUICK_QUESTIONS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  className="chip"
                  onClick={() => askQuestion(prompt)}
                  disabled={loading || cooldown > 0 || !matchId}
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          items.map((item) => (
            <React.Fragment key={item.id}>
              <div className="ask-question">{item.question}</div>
              <div className={`ask-answer ${item.refused ? 'refused' : ''}`}>
                {item.refused && (
                  <div
                    className="ask-meta"
                    style={{ marginTop: 0, marginBottom: 4, color: 'var(--coral)', fontWeight: 600 }}
                  >
                    Outside live match data
                  </div>
                )}
                <div>{item.answer}</div>
              </div>
            </React.Fragment>
          ))
        )}
        {loading && (
          <div
            role="status"
            style={{ fontSize: '0.8rem', color: 'var(--sky)', display: 'flex', alignItems: 'center', gap: 7 }}
          >
            <div className="spinner" style={{ width: 15, height: 15, borderWidth: 2 }} aria-hidden="true" />
            <span>Checking live scorecard...</span>
          </div>
        )}
        <div ref={endRef} />
      </div>

      {activeError && (
        <div id="ask-error" className="banner error" style={{ margin: '0 12px 8px' }} role="alert">
          <AlertCircle size={15} style={{ flexShrink: 0 }} aria-hidden="true" />
          <span>{activeError}</span>
        </div>
      )}

      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          askQuestion(question);
        }}
      >
        <label htmlFor="ask-input" className="sr-only">Ask a question about this match</label>
        {voice.supported && (
          <button
            type="button"
            className={`btn-secondary ${voice.listening ? 'listening' : ''}`}
            onClick={voice.toggleListening}
            aria-pressed={voice.listening}
            aria-label={voice.listening ? 'Stop listening' : 'Ask using voice'}
            title={voice.listening ? 'Stop listening' : 'Ask using voice'}
            disabled={loading || cooldown > 0}
          >
            {voice.listening ? <MicOff size={15} aria-hidden="true" /> : <Mic size={15} aria-hidden="true" />}
          </button>
        )}
        <input
          id="ask-input"
          className="input"
          type="text"
          maxLength={400}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder={
            cooldown > 0
              ? `Wait ${cooldown}s to ask again`
              : voice.listening
              ? 'Listening for your question'
              : 'Ask about this match'
          }
          aria-invalid={Boolean(activeError)}
          aria-describedby={activeError ? 'ask-error' : undefined}
          disabled={loading || cooldown > 0}
        />
        <button className="btn-primary" type="submit" disabled={loading || cooldown > 0 || !question.trim()}>
          <Send size={15} aria-hidden="true" />
          <span className="sr-only">{loading ? 'Checking scorecard' : 'Ask question'}</span>
        </button>
      </form>
    </div>
  );
}
