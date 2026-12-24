import React, { useState } from 'react';
import { Sparkles, Mic, MicOff, Send, ShieldCheck } from 'lucide-react';
import { apiRequest } from '../api.js';
import { useVoiceAsk } from '../useVoiceAsk.js';

const SUGGESTED = [
  'Who is the top scorer?',
  'Who took the most wickets?',
  'What is the run rate?',
  'How many sixes and fours?',
  'What is the weather tomorrow?'
];

export default function AskMatchPanel({ matchId }) {
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState([]);
  const [error, setError] = useState('');

  async function askQuestion(rawQ) {
    const q = String(rawQ || '').trim();
    if (!q) return;

    setLoading(true);
    setError('');
    setQuestion('');
    try {
      const res = await apiRequest(`/api/matches/${matchId}/ask`, {
        method: 'POST',
        body: { question: q }
      });
      setItems((prev) => [
        ...prev,
        {
          id: `${Date.now()}-${Math.random()}`,
          question: q,
          answer: res.answer,
          refused: res.refused,
          source: res.source,
          citations: res.citations || []
        }
      ]);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  const voice = useVoiceAsk((transcript) => {
    setQuestion(transcript);
    askQuestion(transcript);
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
      <div className="chips-row" aria-label="Suggested match questions">
        {SUGGESTED.map((s) => (
          <button key={s} type="button" className="chip" disabled={loading} onClick={() => askQuestion(s)}>
            {s}
          </button>
        ))}
      </div>

      <div className="messages-scroll" role="log" aria-live="polite" aria-label="Ask the match answers">
        {items.length === 0 ? (
          <div className="state-box" style={{ padding: '24px 12px' }}>
            <Sparkles size={22} color="var(--purple)" />
            <span>
              Ask anything about the stored match data. Grounded strictly in verified ball records — zero invented stats.
            </span>
            <span style={{ fontSize: '0.72rem', color: 'var(--text-dim)', display: 'flex', alignItems: 'center', gap: 4 }}>
              <ShieldCheck size={13} /> Numeric verifier & out-of-scope guardrails active
            </span>
          </div>
        ) : (
          items.map((item) => (
            <React.Fragment key={item.id}>
              <div className="ask-question">{item.question}</div>
              <div className={`ask-answer ${item.refused ? 'refused' : ''}`}>
                <div>{item.answer}</div>
                <div className="ask-meta">
                  <span>{item.refused ? 'Refused (out of scope)' : 'Grounded answer'}</span>
                  <span>Source: {item.source}</span>
                  {item.citations.length > 0 && <span>Data: {item.citations.join(', ')}</span>}
                </div>
              </div>
            </React.Fragment>
          ))
        )}
        {loading && (
          <div style={{ fontSize: '0.78rem', color: 'var(--purple)', display: 'flex', alignItems: 'center', gap: 7 }}>
            <div className="spinner" style={{ width: 15, height: 15, borderWidth: 2 }} />
            Querying verified match facts...
          </div>
        )}
      </div>

      {(error || voice.error) && (
        <div className="banner error" style={{ margin: '0 12px 8px' }} role="alert">
          {error || voice.error}
        </div>
      )}

      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          askQuestion(question);
        }}
      >
        <label htmlFor="ask-input" className="sr-only">
          Ask a question about the match
        </label>
        {voice.supported && (
          <button
            type="button"
            className={`btn-secondary ${voice.listening ? 'listening' : ''}`}
            onClick={voice.toggleListening}
            aria-label={voice.listening ? 'Stop voice listening' : 'Ask using voice'}
            title="Voice Ask the Match"
          >
            {voice.listening ? <MicOff size={15} /> : <Mic size={15} />}
          </button>
        )}
        <input
          id="ask-input"
          className="input"
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder={voice.listening ? 'Listening...' : 'Ask the match (e.g. top scorer)...'}
          disabled={loading}
        />
        <button className="btn-primary" type="submit" disabled={loading || !question.trim()}>
          <Send size={15} aria-hidden="true" />
          <span className="sr-only">Ask</span>
        </button>
      </form>
    </div>
  );
}
