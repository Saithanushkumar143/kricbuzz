import React, { useEffect, useState } from 'react';
import { ExternalLink, RefreshCw, Send, Sparkles, Radio, Clock, ShieldCheck } from 'lucide-react';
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
        <div className="state-box">
          <div className="spinner" />
          <span>Fetching real-time scorecard and ball-by-ball commentary...</span>
        </div>
      </section>
    );
  }

  if (error && !detail) {
    return (
      <section className="scorecard-hero">
        <div className="state-box" role="alert">
          <span style={{ color: 'var(--red-text)' }}>{error}</span>
          <button type="button" className="btn-primary" onClick={onRefresh}>
            Retry Live Feed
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
      <section className="scorecard-hero" aria-label="Real world live scoreboard" aria-live="polite">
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
                {detail.state === 'live' ? 'REAL LIVE' : detail.state === 'result' ? 'RESULT' : 'SCHEDULED'}
              </span>
            </div>

            {active ? (
              <>
                <div className="score-main-line">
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

            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', fontSize: '0.75rem', color: 'var(--text-dim)', marginTop: 6 }}>
              <span>{detail.venue || detail.seriesName}</span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--emerald-bright)', fontWeight: 700 }}>
                <Clock size={12} /> Auto-updates every 8s ({lastPollSec}s ago)
              </span>
              <a
                href={detail.cricinfoUrl}
                target="_blank"
                rel="noopener noreferrer"
                style={{ color: 'var(--blue-text)', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 3, textDecoration: 'none' }}
              >
                ESPNcricinfo <ExternalLink size={11} />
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
              style={{ height: 'auto', minHeight: 50 }}
              onClick={onRefresh}
              disabled={loading}
              aria-label="Refresh live match now"
            >
              <RefreshCw size={14} className={loading ? 'spin-icon' : ''} />
              Sync
            </button>
          </div>
        </div>

        {/* Live Match Status Strip */}
        <div
          className="chase-banner"
          style={{
            background: detail.state === 'result' ? 'var(--blue-bg)' : 'var(--emerald-bg)',
            color: detail.state === 'result' ? 'var(--blue-text)' : 'var(--emerald-bright)'
          }}
        >
          {detail.status}
        </div>

        {/* Live Batters, Bowlers & Recent Balls */}
        {active && (
          <div className="players-strip">
            <div className="mini-stat-list">
              {detail.batters.length === 0 ? (
                <span style={{ fontSize: '0.78rem', color: 'var(--text-dim)' }}>Batters updating...</span>
              ) : (
                detail.batters.map((b) => (
                  <div key={b.id} className="mini-player">
                    <span className="mini-player-name">
                      {b.name} {b.isStriker && <span className="strike-star">*</span>}
                    </span>
                    <span className="mini-player-val tabular">
                      <strong>{b.runs}</strong> ({b.balls}) · {b.fours}×4 {b.sixes}×6
                    </span>
                  </div>
                ))
              )}
            </div>

            <div className="mini-stat-list">
              {detail.bowlers.length === 0 ? (
                <span style={{ fontSize: '0.78rem', color: 'var(--text-dim)' }}>Bowlers updating...</span>
              ) : (
                detail.bowlers.map((bw) => (
                  <div key={bw.id} className="mini-player">
                    <span className="mini-player-name" style={{ color: bw.isCurrent ? 'var(--text)' : 'var(--text-muted)' }}>
                      <span style={{ fontSize: '0.64rem', color: 'var(--text-dim)', textTransform: 'uppercase' }}>
                        {bw.isCurrent ? 'Bowl' : 'Prev'}
                      </span>
                      {bw.name}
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
                <span style={{ fontSize: '0.74rem', color: 'var(--text-dim)' }}>No balls yet</span>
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

      {/* Two-column Live Commentary + Live Ask AI */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(310px, 1fr))', gap: 14, alignItems: 'start' }}>
        {/* Live Ball-by-Ball Commentary */}
        <section className="panel" aria-label="Live ball by ball commentary">
          <div className="panel-header">
            <h3 className="panel-title">
              <Radio size={15} color="var(--red)" />
              Live Ball-by-Ball Commentary
            </h3>
            <span style={{ fontSize: '0.7rem', color: 'var(--text-dim)', fontWeight: 700 }}>
              {detail.commentary.length} balls
            </span>
          </div>

          <div className="feed-list">
            {detail.commentary.length === 0 ? (
              <div className="state-box">No ball-by-ball commentary yet for this match.</div>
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

                return (
                  <article key={c.id} className={`feed-item ${rowClass}`}>
                    <div className="feed-left">
                      <span className={chipClass}>{shortEvent}</span>
                      <span className="feed-over tabular">{c.oversActual}</span>
                    </div>
                    <div className="feed-content">
                      <div className="feed-desc">
                        {c.players} — <strong>{c.event}</strong>
                        {c.speedKph ? <span style={{ fontSize: '0.7rem', color: 'var(--text-dim)', marginLeft: 6 }}>{c.speedKph} kph</span> : null}
                      </div>
                      {c.dismissal && (
                        <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--red-text)' }}>{c.dismissal}</div>
                      )}
                      {c.text && <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', lineHeight: 1.42 }}>{c.text}</div>}
                    </div>
                  </article>
                );
              })
            )}
          </div>
        </section>

        {/* Live Match Grounded Ask AI */}
        <section className="panel" aria-label="Ask the live match">
          <div className="panel-header">
            <h3 className="panel-title">
              <Sparkles size={15} color="var(--purple)" />
              Ask This Live Match
            </h3>
            <span style={{ fontSize: '0.67rem', color: 'var(--emerald-bright)', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 3 }}>
              <ShieldCheck size={12} /> Live Data Only
            </span>
          </div>

          <div className="chips-row">
            {REAL_SUGGESTED.map((s) => (
              <button key={s} type="button" className="chip" disabled={asking} onClick={() => askLiveMatch(s)}>
                {s}
              </button>
            ))}
          </div>

          <div className="messages-scroll">
            {qaItems.length === 0 ? (
              <div className="state-box">
                <Sparkles size={20} color="var(--purple)" />
                <span>Ask about live batters, bowlers, run rate, target, or latest delivery from this real match.</span>
              </div>
            ) : (
              qaItems.map((it) => (
                <React.Fragment key={it.id}>
                  <div className="ask-question">{it.question}</div>
                  <div className={`ask-answer ${it.refused ? 'refused' : ''}`}>{it.answer}</div>
                </React.Fragment>
              ))
            )}
            {asking && <div style={{ fontSize: '0.78rem', color: 'var(--purple)' }}>Checking live match scorecard...</div>}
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
              placeholder="Ask about this live match..."
              disabled={asking}
            />
            <button className="btn-primary" type="submit" disabled={asking || !question.trim()}>
              <Send size={15} />
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
