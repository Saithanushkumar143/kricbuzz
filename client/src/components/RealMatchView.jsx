import React, { useEffect, useState } from 'react';
import { ExternalLink, RefreshCw, Send, MessageCircleQuestion, Radio, Clock, ShieldCheck } from 'lucide-react';
import { apiRequest } from '../api.js';

function getCrestClass(shortCode) {
  const allowed = ['IND', 'AUS', 'BLR', 'CHE', 'SL'];
  return allowed.includes(shortCode) ? `crest-${shortCode}` : 'crest-DEFAULT';
}

function realBallChipClass(b) {
  if (b.isWicket) return 'ball-chip wicket';
  if (b.isSix) return 'ball-chip six';
  if (b.isFour) return 'ball-chip four';
  if (b.isExtra) return 'ball-chip extra';
  return 'ball-chip';
}

const REAL_SUGGESTED = [
  'Who is batting right now?',
  'Who is bowling?',
  'What is the run rate?',
  'What happened on the last ball?',
  'What is the score?'
];

export default function RealMatchView({ detail, loading, error, onRefresh, lastPollSec }) {
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [qaItems, setQaItems] = useState([]);
  const [flash, setFlash] = useState(false);

  const scoreKey = `${detail?.activeInnings?.runs}-${detail?.activeInnings?.wickets}-${detail?.activeInnings?.overs}`;
  useEffect(() => {
    if (!detail) return;
    setFlash(true);
    const t = setTimeout(() => setFlash(false), 500);
    return () => clearTimeout(t);
  }, [scoreKey]);

  useEffect(() => {
    setQaItems([]);
  }, [detail?.matchId]);

  async function askLiveMatch(rawQ) {
    const q = String(rawQ || '').trim();
    if (!q || !detail?.matchId) return;
    setAsking(true);
    setQuestion('');
    try {
      const res = await apiRequest(`/api/world-matches/${detail.matchId}/ask`, {
        method: 'POST',
        body: { question: q }
      });
      setQaItems((prev) => [
        ...prev,
        { id: `${Date.now()}`, question: q, answer: res.answer, refused: res.refused }
      ]);
    } catch (err) {
      setQaItems((prev) => [
        ...prev,
        { id: `${Date.now()}`, question: q, answer: err.message, refused: true }
      ]);
    } finally {
      setAsking(false);
    }
  }

  if (loading && !detail) {
    return (
      <section className="scorecard-hero">
        <div className="state-box" role="status">
          <div className="spinner" aria-hidden="true" />
          <span>Loading scorecard and ball-by-ball commentary...</span>
        </div>
      </section>
    );
  }

  if (error && !detail) {
    return (
      <section className="scorecard-hero">
        <div className="state-box" role="alert">
          <span style={{ color: 'var(--coral)' }}>{error}</span>
          <button type="button" className="btn-primary" onClick={onRefresh}>
            Retry
          </button>
        </div>
      </section>
    );
  }

  if (!detail) return null;

  const active = detail.activeInnings;
  const innList = detail.innings || [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Hero Real-Time Scorecard */}
      <section className="scorecard-hero" aria-label="Live match scoreboard">
        <div className="scorecard-top">
          <div>
            <div className="team-label-row">
              {active && (
                <span className={`team-crest ${getCrestClass(active.battingShort)}`} aria-hidden="true">
                  {active.battingShort}
                </span>
              )}
              <span className="batting-team-name">{detail.title}</span>
              <span className={`live-chip ${detail.state === 'result' ? 'result' : detail.state === 'upcoming' ? 'upcoming' : ''}`}>
                <span className="dot" aria-hidden="true" />
                {detail.state === 'live' ? 'Live' : detail.state === 'result' ? 'Result' : 'Scheduled'}
              </span>
            </div>

            {active ? (
              <>
                <div
                  className="score-main-line"
                  role="status"
                  aria-live="polite"
                  aria-label={`${active.battingShort} ${active.runs} for ${active.wickets} in ${active.overs} overs`}
                >
                  <span style={{ fontFamily: 'var(--font-display)', fontSize: '1.15rem', fontWeight: 700, color: 'var(--text-muted)' }}>
                    {active.battingShort}
                  </span>
                  <span className={`score-big tabular ${flash ? 'flash' : ''}`}>
                    {active.runs}/{active.wickets}
                  </span>
                  <span className="overs-big tabular">
                    ({active.overs}{active.overLimit ? ` / ${active.overLimit}` : ''} ov)
                  </span>
                </div>

                {innList.length > 1 && (
                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 6, fontSize: '0.8rem', color: 'var(--text-muted)', fontWeight: 600 }} className="tabular">
                    {innList.map((i) => (
                      <span key={i.inningsNumber}>
                        {i.battingShort}: <strong>{i.runs}/{i.wickets}</strong> ({i.overs})
                      </span>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <div style={{ fontSize: '0.95rem', fontWeight: 700, marginTop: 6 }}>{detail.status}</div>
            )}

            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: 6 }}>
              <span>{detail.venue || detail.seriesName}</span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--sky-bright)', fontWeight: 600 }}>
                <Clock size={12} aria-hidden="true" />
                <span>Updates every 8s ({lastPollSec}s ago)</span>
              </span>
              <a
                href={detail.cricinfoUrl}
                target="_blank"
                rel="noopener noreferrer"
                style={{ color: 'var(--sky-bright)', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4, textDecoration: 'none' }}
              >
                ESPNcricinfo
                <ExternalLink size={12} aria-hidden="true" />
                <span className="sr-only">(opens in new tab)</span>
              </a>
            </div>
          </div>

          <div className="metrics-grid">
            {active && (
              <>
                <div className="metric-box">
                  <div className="metric-label">CRR</div>
                  <div className="metric-value tabular">{Number(active.runRate || 0).toFixed(2)}</div>
                </div>
                {active.requiredRunRate !== null && (
                  <div className="metric-box">
                    <div className="metric-label">RRR</div>
                    <div className="metric-value tabular" style={{ color: 'var(--amber)' }}>
                      {Number(active.requiredRunRate).toFixed(2)}
                    </div>
                  </div>
                )}
                {active.target && (
                  <div className="metric-box">
                    <div className="metric-label">Target</div>
                    <div className="metric-value tabular">{active.target}</div>
                  </div>
                )}
              </>
            )}
            <button
              type="button"
              className="btn-secondary"
              style={{ height: 'auto', minHeight: 50, cursor: 'pointer' }}
              onClick={onRefresh}
              disabled={loading}
              aria-label="Refresh live match now"
            >
              <RefreshCw size={14} className={loading ? 'spin-icon' : ''} aria-hidden="true" />
              Sync
            </button>
          </div>
        </div>

        {/* Live Match Status Strip */}
        <div
          className="chase-banner"
          style={{
            background: detail.state === 'result' ? 'var(--note-bg)' : 'var(--emerald-bg)',
            color: detail.state === 'result' ? 'var(--cream)' : 'var(--sky-bright)'
          }}
        >
          {detail.status}
        </div>

        {/* Live Batters, Bowlers & Recent Balls */}
        {active && (
          <div className="players-strip">
            <div className="mini-stat-list">
              {detail.batters.length === 0 ? (
                <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Waiting for batter details.</span>
              ) : (
                detail.batters.map((b) => (
                  <div key={b.id} className="mini-player">
                    <span className="mini-player-name">
                      {b.name}
                      {b.isStriker && (
                        <>
                          {' '}
                          <span className="strike-star" aria-hidden="true">*</span>
                          <span className="sr-only"> (on strike)</span>
                        </>
                      )}
                    </span>
                    <span className="mini-player-val tabular" style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                      <span>
                        <strong>{b.runs}</strong> ({b.balls})
                      </span>
                      <span style={{ color: 'var(--text-muted)' }}>
                        {b.fours}×4 {b.sixes}×6
                      </span>
                    </span>
                  </div>
                ))
              )}
            </div>

            <div className="mini-stat-list">
              {detail.bowlers.length === 0 ? (
                <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Waiting for bowler details.</span>
              ) : (
                detail.bowlers.map((bw) => (
                  <div key={bw.id} className="mini-player">
                    <span
                      className="mini-player-name"
                      style={{ color: bw.isCurrent ? 'var(--text)' : 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: 6 }}
                    >
                      <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                        {bw.isCurrent ? 'Bowl' : 'Prev'}
                      </span>
                      <span>{bw.name}</span>
                    </span>
                    <span className="mini-player-val tabular">
                      <strong>{bw.wickets}/{bw.runs}</strong> ({bw.overs})
                    </span>
                  </div>
                ))
              )}
            </div>

            <div className="over-strip">
              <span className="over-strip-label">Recent</span>
              {(active.currentOverBalls || []).length === 0 ? (
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>No deliveries in this over yet.</span>
              ) : (
                active.currentOverBalls.map((b, idx) => (
                  <span key={`${b.over}-${b.ballNum}-${idx}`} className={realBallChipClass(b)}>
                    {b.label}
                  </span>
                ))
              )}
            </div>
          </div>
        )}
      </section>

      {/* Two-column Live Commentary + Match Q&A */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(310px, 1fr))', gap: 14, alignItems: 'start' }}>
        {/* Live Ball-by-Ball Commentary */}
        <section className="panel" aria-label="Live ball-by-ball commentary">
          <div className="panel-header">
            <h3 className="panel-title">
              <Radio size={15} color="var(--coral)" aria-hidden="true" />
              Live commentary
            </h3>
            <span className="tabular" style={{ fontSize: '0.74rem', color: 'var(--text-muted)', fontWeight: 600 }}>
              {detail.commentary.length} {detail.commentary.length === 1 ? 'ball' : 'balls'}
            </span>
          </div>

          <div className="feed-list" role="log" aria-live="polite" aria-label="Live ball-by-ball commentary">
            {detail.commentary.length === 0 ? (
              <div className="state-box">No commentary published yet for this match.</div>
            ) : (
              detail.commentary.map((c) => {
                const rowClass = c.isWicket ? 'wicket-row' : c.isSix ? 'six-row' : c.isFour ? 'boundary-row' : '';
                const chipClass = c.isWicket
                  ? 'ball-chip wicket'
                  : c.isSix
                  ? 'ball-chip six'
                  : c.isFour
                  ? 'ball-chip four'
                  : 'ball-chip';
                const shortEvent = c.isWicket ? 'W' : c.isSix ? '6' : c.isFour ? '4' : c.event?.replace(/\s*runs?|\s*run/i, '').slice(0, 3) || '•';
                const ballAria = c.isWicket ? 'Wicket' : c.isSix ? 'Six' : c.isFour ? 'Four' : c.event || 'Dot ball';

                return (
                  <article key={c.id} className={`feed-item ${rowClass}`}>
                    <div className="feed-left">
                      <span className={chipClass} aria-label={ballAria}>{shortEvent}</span>
                      <span className="feed-over tabular">{c.oversActual}</span>
                    </div>
                    <div className="feed-content">
                      <div className="feed-desc" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: 6 }}>
                        <span>{c.players}</span>
                        <strong>{c.event}</strong>
                        {c.speedKph ? (
                          <span className="tabular" style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                            {c.speedKph} kph
                          </span>
                        ) : null}
                      </div>
                      {c.dismissal && (
                        <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--coral)' }}>{c.dismissal}</div>
                      )}
                      {c.text && <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>{c.text}</div>}
                    </div>
                  </article>
                );
              })
            )}
          </div>
        </section>

        {/* Match Q&A */}
        <section className="panel" aria-label="Match Q&A">
          <div className="panel-header">
            <h3 className="panel-title">
              <MessageCircleQuestion size={16} color="var(--sky)" aria-hidden="true" />
              Match Q&A
            </h3>
            <span style={{ fontSize: '0.72rem', color: 'var(--sky-bright)', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <ShieldCheck size={13} aria-hidden="true" /> Live data only
            </span>
          </div>

          <div className="chips-row">
            {REAL_SUGGESTED.map((s) => (
              <button key={s} type="button" className="chip" disabled={asking} onClick={() => askLiveMatch(s)}>
                {s}
              </button>
            ))}
          </div>

          <div className="messages-scroll" aria-live="polite">
            {qaItems.length === 0 ? (
              <div className="state-box">
                <MessageCircleQuestion size={20} color="var(--sky)" aria-hidden="true" />
                <span>Ask about the score, batters, bowlers, run rate, target, or latest ball.</span>
              </div>
            ) : (
              qaItems.map((it) => (
                <React.Fragment key={it.id}>
                  <div className="ask-question">{it.question}</div>
                  <div className={`ask-answer ${it.refused ? 'refused' : ''}`}>{it.answer}</div>
                </React.Fragment>
              ))
            )}
            {asking && (
              <div style={{ fontSize: '0.78rem', color: 'var(--sky)' }} role="status">
                Checking live scorecard...
              </div>
            )}
          </div>

          <form
            className="composer"
            onSubmit={(e) => {
              e.preventDefault();
              askLiveMatch(question);
            }}
          >
            <input
              className="input"
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask about this match..."
              aria-label="Ask a question about this match"
              disabled={asking}
            />
            <button
              className="btn-primary"
              type="submit"
              disabled={asking || !question.trim()}
              aria-label="Send question"
            >
              <Send size={15} aria-hidden="true" />
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
