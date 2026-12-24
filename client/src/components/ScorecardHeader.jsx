import React, { useEffect, useState } from 'react';

function ballChipClass(label, isWicket, extraType) {
  if (isWicket || label === 'W') return 'ball-chip wicket';
  if (extraType === 'wide' || extraType === 'noball' || String(label).includes('wd') || String(label).includes('nb')) {
    return 'ball-chip extra';
  }
  if (String(label) === '6') return 'ball-chip six';
  if (String(label) === '4') return 'ball-chip four';
  return 'ball-chip';
}

function getCrestClass(shortCode) {
  const allowed = ['IND', 'AUS', 'BLR', 'CHE', 'SL'];
  return allowed.includes(shortCode) ? `crest-${shortCode}` : 'crest-DEFAULT';
}

export default function ScorecardHeader({ scorecard, lastSeq }) {
  const [flash, setFlash] = useState(false);

  useEffect(() => {
    if (!lastSeq) return;
    setFlash(true);
    const t = setTimeout(() => setFlash(false), 450);
    return () => clearTimeout(t);
  }, [lastSeq]);

  if (!scorecard) {
    return (
      <section className="scorecard-hero" aria-label="Live scoreboard loading">
        <div className="state-box">
          <div className="spinner" aria-hidden="true" />
          <span>Loading live scorecard...</span>
        </div>
      </section>
    );
  }

  const active = scorecard.activeInnings;
  const inn1 = scorecard.innings?.[0];
  const currentInnObj = scorecard.innings?.[(scorecard.currentInnings || 1) - 1] || inn1;
  const overSummaries = currentInnObj?.overSummaries || [];
  const maxOverRuns = Math.max(12, ...overSummaries.map((o) => o.runs || 0));
  const isCompleted = scorecard.phase === 'completed';

  return (
    <section className="scorecard-hero" aria-label="Live cricket scoreboard" aria-live="polite">
      <div className="scorecard-top">
        <div>
          <div className="team-label-row">
            <span className={`team-crest ${getCrestClass(active.battingShort)}`} aria-hidden="true">
              {active.battingShort}
            </span>
            <span className="batting-team-name">{active.battingTeam}</span>
            <span className={`live-chip ${isCompleted ? 'completed' : ''}`}>
              <span className="dot" aria-hidden="true" />
              {isCompleted ? 'FINAL' : 'LIVE SIM'}
            </span>
            {scorecard.currentInnings === 2 && inn1 && (
              <span style={{ fontSize: '0.76rem', color: 'var(--text-dim)', fontWeight: 600 }} className="tabular">
                vs {inn1.battingShort} {inn1.runs}/{inn1.wickets} ({inn1.overs})
              </span>
            )}
          </div>

          <div className="score-main-line">
            <span className={`score-big tabular ${flash ? 'flash' : ''}`}>
              {active.runs}/{active.wickets}
            </span>
            <span className="overs-big tabular">
              ({active.overs} / {scorecard.oversLimit} ov)
            </span>
          </div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)', marginTop: 4, fontWeight: 500 }}>
            {scorecard.venue} · Interactive Ball-by-Ball Engine · Cycle #{scorecard.cycle} · Seq #{scorecard.lastSeq}
          </div>
        </div>

        <div className="metrics-grid">
          <div className="metric-box">
            <div className="metric-label">CRR</div>
            <div className="metric-value tabular">{Number(active.runRate || 0).toFixed(2)}</div>
          </div>
          {scorecard.requiredRunRate !== null && !isCompleted && (
            <div className="metric-box">
              <div className="metric-label">RRR</div>
              <div className="metric-value tabular" style={{ color: 'var(--amber)' }}>
                {Number(scorecard.requiredRunRate).toFixed(2)}
              </div>
            </div>
          )}
          {scorecard.target !== null && (
            <div className="metric-box">
              <div className="metric-label">Target</div>
              <div className="metric-value tabular">{scorecard.target}</div>
            </div>
          )}
          <div className="metric-box">
            <div className="metric-label">4s / 6s</div>
            <div className="metric-value tabular">
              {active.fours || 0} / {active.sixes || 0}
            </div>
          </div>
        </div>
      </div>

      {isCompleted && scorecard.resultText && (
        <div className="chase-banner" style={{ background: 'var(--blue-bg)', color: 'var(--blue-text)' }}>
          {scorecard.resultText}
        </div>
      )}

      {!isCompleted && scorecard.target !== null && scorecard.requiredRuns !== null && (
        <div className="chase-banner tabular">
          {active.battingShort} need <strong>{scorecard.requiredRuns}</strong> runs from{' '}
          <strong>{scorecard.remainingBalls}</strong> balls to win
        </div>
      )}

      <div className="players-strip">
        <div className="mini-stat-list" aria-label="Batters at crease">
          {active.striker && (
            <div className="mini-player">
              <span className="mini-player-name">
                {active.striker.name} <span className="strike-star" aria-label="on strike">*</span>
              </span>
              <span className="mini-player-val tabular">
                <strong>{active.striker.runs}</strong> ({active.striker.balls})
              </span>
            </div>
          )}
          {active.nonStriker && (
            <div className="mini-player">
              <span className="mini-player-name" style={{ color: 'var(--text-muted)', fontWeight: 600 }}>
                {active.nonStriker.name}
              </span>
              <span className="mini-player-val tabular">
                <strong>{active.nonStriker.runs}</strong> ({active.nonStriker.balls})
              </span>
            </div>
          )}
        </div>

        <div className="mini-stat-list" aria-label="Current bowler">
          {active.currentBowler && (
            <div className="mini-player">
              <span className="mini-player-name">
                <span style={{ fontSize: '0.66rem', color: 'var(--text-dim)', textTransform: 'uppercase' }}>Bowl</span>
                {active.currentBowler.name}
              </span>
              <span className="mini-player-val tabular">
                <strong>
                  {active.currentBowler.wickets}/{active.currentBowler.runs}
                </strong>{' '}
                ({active.currentBowler.overs})
              </span>
            </div>
          )}
          {active.currentPartnership && (
            <div className="mini-player">
              <span style={{ fontSize: '0.75rem', color: 'var(--text-dim)', fontWeight: 600 }}>Partnership</span>
              <span className="mini-player-val tabular">
                <strong>{active.currentPartnership.runs}</strong> ({active.currentPartnership.balls})
              </span>
            </div>
          )}
        </div>

        <div className="over-strip" aria-label="Current over deliveries">
          <span className="over-strip-label">This Over</span>
          {(active.currentOverBalls || []).length === 0 ? (
            <span style={{ fontSize: '0.74rem', color: 'var(--text-dim)' }}>Waiting for first ball...</span>
          ) : (
            active.currentOverBalls.map((b) => (
              <span
                key={b.seq}
                className={ballChipClass(b.label, b.isWicket, b.extraType)}
                title={`Ball #${b.seq}: ${b.label}`}
              >
                {b.label}
              </span>
            ))
          )}
        </div>
      </div>

      {/* Live Over Momentum Spark Bars */}
      {overSummaries.length > 0 && (
        <div className="momentum-row" aria-label="Runs per over momentum">
          <span className="momentum-label">Over Flow</span>
          {overSummaries.slice(-10).map((ov) => {
            const pct = Math.max(14, Math.round((ov.runs / maxOverRuns) * 34));
            const barClass = ov.wickets > 0 ? 'wkt' : ov.runs >= 11 ? 'high' : ov.runs <= 5 ? 'low' : '';
            return (
              <div key={ov.over} className="momentum-bar-wrap" title={`Over ${ov.over}: ${ov.runs} runs, ${ov.wickets} wkts`}>
                <div className={`momentum-bar ${barClass}`} style={{ height: pct }} />
                <span className="momentum-ov tabular">{ov.runs}</span>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
