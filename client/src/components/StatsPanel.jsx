import React, { useState } from 'react';
import { BarChart3, FileText } from 'lucide-react';

function ManhattanChart({ overSummaries }) {
  if (!overSummaries || overSummaries.length === 0) return null;
  const maxRuns = Math.max(12, ...overSummaries.map((o) => o.runs || 0));
  const chartHeight = 110;

  return (
    <div className="manhattan-box" role="region" aria-label="Runs per over chart">
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 8,
          marginBottom: 10,
          fontSize: '0.78rem',
          fontWeight: 700,
          color: 'var(--text)'
        }}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontFamily: 'var(--font-display)' }}>
          <BarChart3 size={14} color="var(--emerald)" aria-hidden="true" />
          Runs per over
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10, fontSize: '0.68rem', fontWeight: 500, color: 'var(--text-dim)' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <span style={{ width: 7, height: 7, borderRadius: 2, background: 'var(--cream)', display: 'inline-block' }} aria-hidden="true" />
            11+ runs
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <span style={{ width: 7, height: 7, borderRadius: '50%', background: 'var(--red)', display: 'inline-block' }} aria-hidden="true" />
            Wicket
          </span>
        </span>
      </div>

      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8, height: chartHeight + 28, paddingTop: 14, overflowX: 'auto' }}>
        {overSummaries.map((ov) => {
          const runs = ov.runs || 0;
          const wickets = ov.wickets || 0;
          const h = Math.max(6, Math.round((runs / maxRuns) * chartHeight));
          const color = runs >= 11 ? 'var(--cream)' : runs >= 6 ? 'var(--emerald)' : 'var(--text-dim)';
          const barLabel = `Over ${ov.over}: ${runs} run${runs === 1 ? '' : 's'}${wickets > 0 ? `, ${wickets} wicket${wickets === 1 ? '' : 's'}` : ''}`;
          return (
            <div
              key={ov.over}
              title={barLabel}
              aria-label={barLabel}
              style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', minWidth: 26, flex: 1 }}
            >
              {wickets > 0 && (
                <div style={{ display: 'flex', gap: 2, marginBottom: 3 }} aria-hidden="true">
                  {Array.from({ length: Math.min(3, wickets) }, (_, idx) => (
                    <span
                      key={idx}
                      style={{
                        width: 7,
                        height: 7,
                        borderRadius: '50%',
                        background: 'var(--red)',
                        display: 'inline-block'
                      }}
                    />
                  ))}
                </div>
              )}
              <span className="tabular" style={{ fontSize: '0.67rem', fontWeight: 700, color: 'var(--text-muted)', marginBottom: 2 }}>
                {runs}
              </span>
              <div
                style={{
                  width: '100%',
                  maxWidth: 28,
                  height: h,
                  background: color,
                  borderRadius: '5px 5px 2px 2px'
                }}
              />
              <span className="tabular" style={{ fontSize: '0.67rem', fontWeight: 700, color: 'var(--text-dim)', marginTop: 4 }}>
                {ov.over}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function StatsPanel({ scorecard, summaries }) {
  const [selectedInn, setSelectedInn] = useState(0);

  if (!scorecard) {
    return (
      <div className="state-box" role="status" aria-live="polite">
        <div className="spinner" aria-hidden="true" />
        <span>Loading scorecard...</span>
      </div>
    );
  }

  const inningsList = scorecard.innings || [];
  const safeIdx = inningsList[selectedInn] ? selectedInn : 0;
  const activeInn = inningsList[safeIdx];
  const batsmen = activeInn?.batsmen || [];
  const bowlers = activeInn?.bowlers || [];
  const fallOfWickets = activeInn?.fallOfWickets || [];

  return (
    <div className="panel-body">
      {(summaries || []).length > 0 && (
        <div style={{ marginBottom: 14 }}>
          {summaries.map((sum) => (
            <div key={`${sum.cycle}-${sum.innings}`} className="summary-card">
              <h4 style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <FileText size={14} color="var(--cream)" aria-hidden="true" />
                  <span>{sum.team} innings {sum.innings} summary</span>
                </span>
                <span className="tabular" style={{ color: 'var(--text-muted)', fontWeight: 600, fontSize: '0.79rem' }}>
                  {sum.scoreLine}
                </span>
              </h4>
              <p style={{ margin: 0, fontSize: '0.8rem', lineHeight: 1.48, color: 'var(--text-soft)' }}>{sum.summary}</p>
              {(sum.highlights || []).length > 0 && (
                <ul>
                  {sum.highlights.map((h, i) => (
                    <li key={i}>{h}</li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      )}

      {inningsList.length > 0 && (
        <div
          className="subtabs"
          role="tablist"
          aria-label="Innings scorecard"
          style={{ borderRadius: 10, border: '1px solid var(--border)', marginBottom: 12 }}
        >
          {inningsList.map((inn, idx) => (
            <button
              key={inn.innings}
              type="button"
              role="tab"
              aria-selected={safeIdx === idx}
              className={`subtab tabular ${safeIdx === idx ? 'active' : ''}`}
              style={{ minHeight: 40, cursor: 'pointer' }}
              onClick={() => setSelectedInn(idx)}
            >
              {inn.battingShort} {inn.runs}/{inn.wickets} ({inn.overs})
            </button>
          ))}
        </div>
      )}

      {!activeInn || batsmen.length === 0 ? (
        <div className="state-box">No batting data yet for innings {safeIdx + 1}.</div>
      ) : (
        <>
          <div className="stats-table-wrap">
            <table className="stats-table">
              <thead>
                <tr>
                  <th>Batter</th>
                  <th className="num">R</th>
                  <th className="num">B</th>
                  <th className="num">4s</th>
                  <th className="num">6s</th>
                  <th className="num">SR</th>
                </tr>
              </thead>
              <tbody>
                {batsmen.map((b) => (
                  <tr key={b.name}>
                    <td className="name-cell">
                      {b.name}
                      {b.isStriker ? ' *' : ''}
                      <span className="dismissal">{b.out ? b.dismissal : 'not out'}</span>
                    </td>
                    <td className="num tabular" style={{ color: 'var(--text)', fontWeight: 800 }}>{b.runs}</td>
                    <td className="num tabular">{b.balls}</td>
                    <td className="num tabular">{b.fours}</td>
                    <td className="num tabular">{b.sixes}</td>
                    <td className="num tabular">{b.strikeRate}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              fontSize: '0.76rem',
              padding: '8px 6px',
              color: 'var(--text-muted)',
              borderBottom: '1px solid var(--border)'
            }}
            className="tabular"
          >
            <span>Extras</span>
            <span>
              <strong>{activeInn.extras?.total ?? 0}</strong> (wd {activeInn.extras?.wides ?? 0}, nb {activeInn.extras?.noBalls ?? 0})
            </span>
          </div>

          <h4 style={{ margin: '14px 0 6px', fontSize: '0.82rem', fontWeight: 700, fontFamily: 'var(--font-display)', color: 'var(--text)' }}>
            Bowling
          </h4>
          {bowlers.length === 0 ? (
            <div className="state-box" style={{ padding: '16px 12px' }}>No bowling figures yet.</div>
          ) : (
            <div className="stats-table-wrap">
              <table className="stats-table">
                <thead>
                  <tr>
                    <th>Bowler</th>
                    <th className="num">O</th>
                    <th className="num">R</th>
                    <th className="num">W</th>
                    <th className="num">Econ</th>
                  </tr>
                </thead>
                <tbody>
                  {bowlers.map((bw) => (
                    <tr key={bw.name}>
                      <td className="name-cell">{bw.name}</td>
                      <td className="num tabular">{bw.overs}</td>
                      <td className="num tabular">{bw.runs}</td>
                      <td className="num tabular" style={{ color: 'var(--sky-bright)', fontWeight: 800 }}>
                        {bw.wickets}
                      </td>
                      <td className="num tabular">{bw.economy}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <ManhattanChart overSummaries={activeInn.overSummaries} />

          {fallOfWickets.length > 0 && (
            <div style={{ marginTop: 14 }}>
              <h4 style={{ margin: '0 0 6px', fontSize: '0.82rem', fontWeight: 700, fontFamily: 'var(--font-display)', color: 'var(--text)' }}>
                Fall of wickets
              </h4>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {fallOfWickets.map((f) => (
                  <span
                    key={f.wicketNumber}
                    className="tabular"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      minHeight: 28,
                      padding: '4px 10px',
                      borderRadius: 999,
                      border: '1px solid var(--border)',
                      background: 'var(--bg-deep)',
                      color: 'var(--text-soft)',
                      fontSize: '0.74rem',
                      fontWeight: 600
                    }}
                  >
                    {f.wicketNumber}-{f.score} ({f.batter}, {f.overs})
                  </span>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
