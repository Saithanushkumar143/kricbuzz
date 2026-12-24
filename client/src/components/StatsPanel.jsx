import React, { useState } from 'react';
import { Sparkles } from 'lucide-react';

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
      {/* AI Innings Summaries (G2) */}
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

      {/* Innings switcher */}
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
                    <td className="num tabular" style={{ color: 'var(--text)', fontWeight: 700 }}>{b.runs}</td>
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
              fontSize: '0.75rem',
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

          <h4 style={{ margin: '14px 0 6px', fontSize: '0.78rem', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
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
                    <td className="num tabular" style={{ color: 'var(--emerald-bright)', fontWeight: 700 }}>
                      {bw.wickets}
                    </td>
                    <td className="num tabular">{bw.economy}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {activeInn.fallOfWickets.length > 0 && (
            <div style={{ marginTop: 14 }}>
              <h4 style={{ margin: '0 0 6px', fontSize: '0.78rem', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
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
