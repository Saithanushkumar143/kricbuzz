import React from 'react';
import { Radio } from 'lucide-react';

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
      <div className="state-box" role="status">
        <div className="spinner" aria-hidden="true" />
        <span>Loading deliveries...</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="state-box" role="alert">
        <span style={{ color: 'var(--coral)' }}>{error}</span>
      </div>
    );
  }

  if (!balls || balls.length === 0) {
    return (
      <div className="state-box" role="status">
        <Radio size={22} color="var(--text-muted)" aria-hidden="true" />
        <span>No deliveries yet. New balls appear here once play starts.</span>
      </div>
    );
  }

  // Render newest first for mobile-friendly live viewing
  const ordered = [...balls].sort((a, b) => b.seq - a.seq);

  return (
    <div className="feed-list" role="log" aria-live="polite" aria-label="Ball-by-ball commentary feed">
      {ordered.map((ball, idx) => {
        const badge = getBallBadge(ball);
        const prev = ordered[idx - 1];
        const showOverHeader =
          idx === 0 || prev.over !== ball.over || prev.innings !== ball.innings || prev.cycle !== ball.cycle;
        const badgeAriaLabel = ball.isWicket
          ? 'Wicket'
          : ball.extraType === 'wide'
          ? `Wide, ${ball.runsTotal} ${ball.runsTotal === 1 ? 'run' : 'runs'}`
          : ball.extraType === 'noball'
          ? `No ball, ${ball.runsTotal} ${ball.runsTotal === 1 ? 'run' : 'runs'}`
          : `${ball.runsTotal} ${ball.runsTotal === 1 ? 'run' : 'runs'}`;

        return (
          <React.Fragment key={ball.seq}>
            {showOverHeader && (
              <div className="over-divider tabular">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                  <span>Innings {ball.innings}</span>
                  <span>Over {ball.over}</span>
                </span>
                <span>
                  {ball.scoreRuns}/{ball.scoreWickets} ({ball.oversDisplay})
                </span>
              </div>
            )}
            <article className={`feed-item ${badge.row}`}>
              <div className="feed-left">
                <span className={badge.cls} aria-label={badgeAriaLabel}>
                  {badge.label}
                </span>
                <span className="feed-over tabular">{ball.oversDisplay}</span>
              </div>
              <div className="feed-content">
                <div className="feed-desc">{ball.description}</div>
                {ball.commentary && (
                  <div className="commentary-note">
                    <span>{ball.commentary}</span>
                  </div>
                )}
                <div className="feed-meta tabular">
                  <span>Seq #{ball.seq}</span>
                  <span>Score {ball.scoreRuns}/{ball.scoreWickets}</span>
                  <span>RR {Number(ball.runRate || 0).toFixed(2)}</span>
                </div>
              </div>
            </article>
          </React.Fragment>
        );
      })}
    </div>
  );
}
