import React, { useState } from 'react';
import { Trophy, Lock, CheckCircle2, Target } from 'lucide-react';
import { apiRequest } from '../api.js';

const BUCKETS = [
  { id: '0-5', label: '0–5', hint: 'Tight over' },
  { id: '6-10', label: '6–10', hint: 'Balanced over' },
  { id: '11+', label: '11+', hint: 'Big over' }
];

export default function PredictionsPanel({
  matchId,
  user,
  predictionData,
  leaderboard,
  onPredictionSubmitted,
  onRequireAuth
}) {
  const [selectedBucket, setSelectedBucket] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const nextOver = predictionData?.nextPredictableOver;
  const myPreds = predictionData?.predictions || [];
  const existingForNext = nextOver
    ? myPreds.find((p) => p.innings === nextOver.innings && p.over === nextOver.over)
    : null;

  async function handleSubmit() {
    if (!user) {
      onRequireAuth?.();
      return;
    }
    if (!nextOver || !selectedBucket) return;

    setSubmitting(true);
    setFeedback(null);
    try {
      await apiRequest(`/api/matches/${matchId}/predictions`, {
        method: 'POST',
        body: {
          innings: nextOver.innings,
          over: nextOver.over,
          bucket: selectedBucket
        }
      });
      setFeedback({ type: 'success', text: `Locked in "${selectedBucket}" for Over ${nextOver.over}!` });
      setSelectedBucket('');
      onPredictionSubmitted?.();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="panel">
      <div className="panel-header">
        <h3 className="panel-title">
          <Target size={16} color="var(--emerald-bright)" aria-hidden="true" />
          Over Predictions
        </h3>
        {user && (
          <span className="tabular" style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--amber)' }}>
            {predictionData?.totalPoints || 0} pts
          </span>
        )}
      </div>

      <div className="panel-body">
        {nextOver ? (
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.8rem' }}>
              <span>
                Predict <strong>Innings {nextOver.innings}, Over {nextOver.over}</strong>
              </span>
              <span style={{ fontSize: '0.68rem', color: 'var(--text-dim)' }}>10 exact · 3 adjacent</span>
            </div>

            {existingForNext ? (
              <div className="banner success" style={{ marginTop: 10 }}>
                <CheckCircle2 size={15} />
                <span>
                  Your pick for Over {nextOver.over}: <strong>{existingForNext.bucket}</strong> (awaiting over completion)
                </span>
              </div>
            ) : (
              <>
                <div className="bucket-grid" role="group" aria-label="Select runs bucket for next over">
                  {BUCKETS.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      className={`bucket-btn ${selectedBucket === b.id ? 'selected' : ''}`}
                      onClick={() => setSelectedBucket(b.id)}
                      aria-pressed={selectedBucket === b.id}
                    >
                      <span className="bucket-val tabular">{b.label}</span>
                      <span className="bucket-sub">{b.hint}</span>
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="btn-primary"
                  style={{ width: '100%' }}
                  disabled={submitting || !selectedBucket}
                  onClick={handleSubmit}
                >
                  {user
                    ? submitting
                      ? 'Submitting...'
                      : `Lock Prediction${selectedBucket ? ` (${selectedBucket})` : ''}`
                    : 'Sign in to Predict'}
                </button>
              </>
            )}
          </div>
        ) : (
          <div className="banner info">
            <Lock size={15} />
            <span>No upcoming overs open for prediction right now.</span>
          </div>
        )}

        {feedback && (
          <div className={`banner ${feedback.type}`} style={{ marginTop: 10 }} role="status">
            {feedback.text}
          </div>
        )}

        {/* Recent user predictions */}
        {user && (predictionData?.history || []).length > 0 && (
          <div style={{ marginTop: 14 }}>
            <div style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--text-dim)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 6 }}>
              Your Recent Picks
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              {predictionData.history.slice(0, 4).map((p) => (
                <div
                  key={p.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    fontSize: '0.76rem',
                    padding: '6px 9px',
                    borderRadius: 8,
                    background: 'var(--bg-elevated)',
                    border: '1px solid var(--border)'
                  }}
                >
                  <span className="tabular">
                    Inn {p.innings} · Ov {p.over} · <strong>{p.bucket}</strong>
                  </span>
                  {p.scored ? (
                    <span
                      className="tabular"
                      style={{
                        fontWeight: 700,
                        color: p.points === 10 ? 'var(--emerald-bright)' : p.points === 3 ? 'var(--amber)' : 'var(--text-dim)'
                      }}
                    >
                      {p.actualRuns}r ({p.actualBucket}) · +{p.points}
                    </span>
                  ) : (
                    <span style={{ color: 'var(--blue)', fontSize: '0.7rem', fontWeight: 600 }}>Pending</span>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Live Leaderboard */}
        <div style={{ marginTop: 16 }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              fontSize: '0.74rem',
              fontWeight: 700,
              color: 'var(--amber)',
              textTransform: 'uppercase',
              letterSpacing: '0.06em',
              marginBottom: 8
            }}
          >
            <Trophy size={14} aria-hidden="true" />
            Live Leaderboard
          </div>

          {!leaderboard || leaderboard.length === 0 ? (
            <div style={{ fontSize: '0.78rem', color: 'var(--text-dim)', padding: '8px 0' }}>
              No predictions yet. Be the first fan on the board!
            </div>
          ) : (
            <div className="leaderboard-list">
              {leaderboard.slice(0, 8).map((row) => (
                <div key={row.userId} className={`lb-row ${user?.id === row.userId ? 'me' : ''}`}>
                  <span className={`lb-rank tabular ${row.rank <= 3 ? `top${row.rank}` : ''}`}>{row.rank}</span>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {row.name}
                      {user?.id === row.userId ? ' (you)' : ''}
                    </div>
                    <div style={{ fontSize: '0.67rem', color: 'var(--text-dim)' }} className="tabular">
                      {row.exactHits} exact · {row.closeHits} close · {row.totalPredictions} picks
                    </div>
                  </div>
                  <span className="lb-pts tabular">{row.points}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
