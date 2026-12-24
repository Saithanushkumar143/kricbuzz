import React from 'react';
import { Sparkles, Radio } from 'lucide-react';

function getBallBadge(ball) {
  if (ball.isWicket) return { label: 'W', cls: 'ball-chip wicket', row: 'wicket-row' };
  if (ball.extraType === 'wide') return { label: ball.runsTotal > 1 ? `${ball.runsTotal}wd` : 'WD', cls: 'ball-chip extra', row: '' };
  if (ball.extraType === 'noball') return { label: ball.runsBatter > 0 ? `${ball.runsTotal}nb` : 'NB', cls: 'ball-chip extra', row: '' };
  if (ball.runsBatter === 6) return { label: '6', cls: 'ball-chip six', row: 'six-row' };
  if (ball.runsBatter === 4) return { label: '4', cls: 'ball-chip four', row: 'boundary-row' };
  return { label: String(ball.runsTotal), cls: 'ball-chip', row: '' };
}

export default function LiveFeed({ balls, loading, error }) {
  if (loading) {
    return (
      <div className="state-box">
        <div className="spinner" aria-hidden="true" />
        <span>Syncing ball-by-ball feed...</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="state-box" role="alert">
        <span style={{ color: '#fca5a5' }}>{error}</span>
      </div>
    );
  }

  if (!balls || balls.length === 0) {
    return (
      <div className="state-box">
        <Radio size={22} color="var(--text-dim)" />
        <span>No deliveries recorded yet. Waiting for the first ball...</span>
      </div>
    );
  }

  // Render newest first for mobile-friendly live viewing
  const ordered = [...balls].sort((a, b) => b.seq - a.seq);

  return (
    <div className="feed-list" role="log" aria-live="polite" aria-label="Ball by ball commentary feed">
      {ordered.map((ball, idx) => {
        const badge = getBallBadge(ball);
        const prev = ordered[idx - 1];
        const showOverHeader =
          idx === 0 || prev.over !== ball.over || prev.innings !== ball.innings || prev.cycle !== ball.cycle;

        return (
          <React.Fragment key={ball.seq}>
            {showOverHeader && (
              <div className="over-divider tabular">
                <span>
                  Innings {ball.innings} · Over {ball.over}
                </span>
                <span>
                  {ball.scoreRuns}/{ball.scoreWickets} ({ball.oversDisplay})
                </span>
              </div>
            )}
            <article className={`feed-item ${badge.row}`}>
              <div className="feed-left">
                <span className={badge.cls} aria-label={ball.isWicket ? 'Wicket' : `${ball.runsTotal} runs`}>
                  {badge.label}
                </span>
                <span className="feed-over tabular">{ball.oversDisplay}</span>
              </div>
              <div className="feed-content">
                <div className="feed-desc">{ball.description}</div>
                {ball.commentary ? (
                  <div className="ai-commentary">
                    <Sparkles size={13} style={{ flexShrink: 0, marginTop: 2, color: 'var(--purple)' }} aria-hidden="true" />
                    <span>{ball.commentary}</span>
                  </div>
                ) : (
                  <div className="feed-meta">
                    <span style={{ color: 'var(--purple)' }}>Generating AI commentary...</span>
                  </div>
                )}
                <div className="feed-meta tabular">
                  <span>Seq #{ball.seq}</span>
                  <span>Score {ball.scoreRuns}/{ball.scoreWickets}</span>
                  <span>RR {Number(ball.runRate || 0).toFixed(2)}</span>
                  {ball.commentarySource && ball.commentarySource !== 'grounded' && (
                    <span style={{ color: 'var(--purple)' }}>AI: {ball.commentarySource}</span>
                  )}
                </div>
              </div>
            </article>
          </React.Fragment>
        );
      })}
    </div>
  );
}
