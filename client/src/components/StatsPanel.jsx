import React, { useState } from 'react';
import { Sparkles, BarChart3 } from 'lucide-react';

function ManhattanChart({ overSummaries }) {
  if (!overSummaries || overSummaries.length === 0) return null;
  const maxRuns = Math.max(12, ...overSummaries.map((o) => o.runs || 0));
  const chartHeight = 110;

  return (
    <div className="manhattan-box">
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: 10,
          fontSize: '0.75rem',
          fontWeight: 700,
          color: 'var(--text)'
        }}
      >
        <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <BarChart3 size={14} color="var(--emerald)" />
          Runs per Over (Manhattan)
        </span>
        <span style={{ fontSize: '0.67rem', color: 'var(--text-dim)' }}>Red dot = wicket</span>
      </div>

      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8, height: chartHeight + 28, paddingTop: 14, overflowX: 'auto' }}>
        {overSummaries.map((ov) => {
          const h = Math.max(6, Math.round(((ov.runs || 0) / maxRuns) * chartHeight));
          const color = ov.runs >= 11 ? '#7c3aed' : ov.runs >= 6 ? 'var(--emerald)' : '#94a3b8';
          return (
            <div key={ov.over} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', minWidth: 26, flex: 1 }}>
              {ov.wickets > 0 && (
                <div style={{ display: 'flex', gap: 2, marginBottom: 3 }} title={`${ov.wickets} wicket(s)`}>
                  {Array.from({ length: Math.min(3, ov.wickets) }, (_, idx) => (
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
                {ov.runs}
              </span>
              <div
                style={{
                  width: '100%',
                  maxWidth: 28,
                  height: h,
                  background: color,
                  borderRadius: '5px 5px 2px 2px',
                  transition: 'height 0.25s ease'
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
      <div className="state-box">
        <div className="spinner" />
        <span>Loading scorecard stats...</span>
      </div>
    );
  }

  const inningsList = scorecard.innings || [];
  const activeInn = inningsList[selectedInn] || inningsList[0];

  return (
    <div className="panel-body">
      {(summaries || []).length > 0 && (
        <div style={{ marginBottom: 14 }}>
          {summaries.map((sum) => (
            <div key={`${sum.cycle}-${sum.innings}`} className="summary-card">
              <h4>
                <Sparkles size={14} color="var(--purple)" />
                Innings {sum.innings} AI Summary · {sum.team} ({sum.scoreLine})
              </h4>
              <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-muted)' }}>{sum.summary}</p>
              <ul>
                {(sum.highlights || []).map((h, i) => (
                  <li key={i}>{h}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}

      <div className="subtabs" style={{ borderRadius: 10, border: '1px solid var(--border)', marginBottom: 12 }}>
        {inningsList.map((inn, idx) => (
          <button
            key={inn.innings}
            type="button"
            className={`subtab ${selectedInn === idx ? 'active' : ''}`}
            onClick={() => setSelectedInn(idx)}
          >
            {inn.battingShort} {inn.runs}/{inn.wickets} ({inn.overs})
          </button>
        ))}
      </div>

      {!activeInn || activeInn.batsmen.length === 0 ? (
        <div className="state-box">Innings {selectedInn + 1} has not started yet.</div>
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
                {activeInn.batsmen.map((b) => (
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
              <strong>{activeInn.extras.total}</strong> (wd {activeInn.extras.wides}, nb {activeInn.extras.noBalls})
            </span>
          </div>

          <h4 style={{ margin: '14px 0 6px', fontSize: '0.75rem', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
            Bowling
          </h4>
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
                {activeInn.bowlers.map((bw) => (
                  <tr key={bw.name}>
                    <td className="name-cell">{bw.name}</td>
                    <td className="num tabular">{bw.overs}</td>
                    <td className="num tabular">{bw.runs}</td>
                    <td className="num tabular" style={{ color: 'var(--emerald-bright)', fontWeight: 800 }}>
                      {bw.wickets}
                    </td>
                    <td className="num tabular">{bw.economy}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ManhattanChart overSummaries={activeInn.overSummaries} />

          {activeInn.fallOfWickets.length > 0 && (
            <div style={{ marginTop: 14 }}>
              <h4 style={{ margin: '0 0 6px', fontSize: '0.75rem', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                Fall of Wickets
              </h4>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {activeInn.fallOfWickets.map((f) => (
                  <span key={f.wicketNumber} className="chip tabular" style={{ cursor: 'default' }}>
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
