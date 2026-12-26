import React, { useMemo, useState } from 'react';
import { BarChart3, ChevronRight, ExternalLink, Info, RefreshCw, Send, MessageCircleQuestion } from 'lucide-react';
import { apiRequest } from '../api.js';
import TeamLogo from './TeamLogo.jsx';

function ballDotClass(label, isWicket, isExtra) {
  const l = String(label || '').toUpperCase();
  if (isWicket || l === 'W') return 'crex-ball-dot wicket';
  if (l === '6') return 'crex-ball-dot six';
  if (l === '4') return 'crex-ball-dot four';
  if (isExtra || /WD|NB|LB|B/.test(l)) return 'crex-ball-dot extra';
  return 'crex-ball-dot';
}

function estimateWinProbability({ runs, wickets, runRate, target, remainingBalls, requiredRunRate, battingFirst }) {
  if (target && requiredRunRate !== null && remainingBalls !== null) {
    if (runs >= target) return 100;
    if (remainingBalls <= 0 || wickets >= 10) return 0;
    const diff = runRate - requiredRunRate;
    const wktPenalty = (wickets - 2) * 5;
    return Math.max(5, Math.min(95, Math.round(52 + diff * 6.5 - wktPenalty)));
  }
  const base = 50 + (runRate - 7.5) * 4.5 - (wickets - 2) * 5.2;
  return Math.max(12, Math.min(90, Math.round(battingFirst ? base : 100 - base)));
}

export default function LiveMatchCrexView({
  subTab,
  onChangeSubTab,
  realDetail,
  realLoading,
  realError,
  lastPollSec,
  onRefreshReal
}) {
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [qaList, setQaList] = useState([]);

  const vm = useMemo(() => {
    if (!realDetail) return null;
    const a = realDetail.activeInnings;
    const batters = realDetail.batters || [];
    const bowlers = realDetail.bowlers || [];
    const recentOvers = realDetail.recentOvers || [];
    const latestOver = recentOvers[recentOvers.length - 1] || null;
    const overRuns = latestOver
      ? latestOver.balls.reduce((sum, b) => {
          const n = parseInt(b.label, 10);
          return sum + (Number.isNaN(n) ? (b.isExtra ? 1 : 0) : n);
        }, 0)
      : 0;
    const lastComm = realDetail.commentary?.[0];
    const callout =
      realDetail.state === 'result'
        ? 'Result'
        : lastComm?.isWicket
        ? 'Wicket'
        : lastComm?.isSix
        ? 'Six'
        : lastComm?.isFour
        ? 'Four'
        : a
        ? 'Live'
        : 'Scheduled';

    const winA = a && !realDetail.limitedDetails
      ? estimateWinProbability({
          runs: a.runs,
          wickets: a.wickets,
          runRate: a.runRate,
          target: a.target,
          remainingBalls: a.remainingBalls,
          requiredRunRate: a.requiredRunRate,
          battingFirst: !a.target
        })
      : 50;

    return {
      title: realDetail.title,
      venue: realDetail.venue || realDetail.seriesName,
      status: realDetail.status,
      batName: a?.battingTeam || realDetail.team1.name,
      batShort: a?.battingShort || realDetail.team1.short,
      batLogo: a?.battingLogo || realDetail.team1.logoUrl || '',
      bowlName: a?.bowlingTeam || realDetail.team2.name,
      bowlShort: a?.bowlingShort || realDetail.team2.short,
      bowlLogo: a?.bowlingLogo || realDetail.team2.logoUrl || '',
      inningsList: realDetail.innings || [],
      limitedDetails: Boolean(realDetail.limitedDetails),
      score: a ? `${a.runs}-${a.wickets}` : '—',
      overs: a?.overs || '',
      crr: a && a.runRate !== null && a.runRate !== undefined ? Number(a.runRate).toFixed(2) : null,
      ballsLeft: a?.remainingBalls ?? null,
      target: a?.target || null,
      rrr: a?.requiredRunRate ?? null,
      callout,
      overLabel: latestOver ? `Over ${latestOver.over}` : 'Current Over',
      overBalls: (latestOver?.balls || []).map((b, i) => ({
        key: `${b.over}-${b.ballNum}-${i}`,
        label: b.label,
        isWicket: b.isWicket,
        isExtra: b.isExtra
      })),
      overSum: overRuns,
      winPctA: winA,
      winPctB: 100 - winA,
      batters: batters.map((b) => ({
        name: b.name,
        isStriker: b.isStriker,
        runs: b.runs,
        balls: b.balls,
        fours: b.fours,
        sixes: b.sixes,
        sr: Number(b.strikeRate || 0).toFixed(1)
      })),
      bowlers: bowlers.map((bw) => ({
        name: bw.name,
        figures: `${bw.wickets}-${bw.runs}`,
        overs: bw.overs,
        econ: Number(bw.economy || 0).toFixed(2)
      })),
      cricinfoUrl: realDetail.cricinfoUrl,
      recentOversChart: recentOvers.map((ov) => ({
        over: ov.over,
        runs: ov.balls.reduce((acc, b) => {
          const n = parseInt(b.label, 10);
          return acc + (Number.isNaN(n) ? (b.isExtra ? 1 : 0) : n);
        }, 0),
        wickets: ov.balls.filter((b) => b.isWicket).length
      }))
    };
  }, [realDetail]);

  async function submitQuestion(e) {
    e.preventDefault();
    const q = question.trim();
    if (!q || !realDetail?.matchId) return;
    setAsking(true);
    setQuestion('');
    try {
      const res = await apiRequest(`/api/world-matches/${realDetail.matchId}/ask`, {
        method: 'POST',
        body: { question: q }
      });
      setQaList((p) => [...p, { id: `${Date.now()}`, question: q, answer: res.answer, refused: res.refused }]);
    } catch (err) {
      setQaList((p) => [...p, { id: `${Date.now()}`, question: q, answer: err.message, refused: true }]);
    } finally {
      setAsking(false);
    }
  }

  if (realLoading && !realDetail) {
    return (
      <div className="state-box" role="status">
        <div className="spinner" aria-hidden="true" />
        <span>Loading live match...</span>
      </div>
    );
  }

  if (realError && !realDetail) {
    return (
      <div className="state-box" role="alert">
        <span style={{ color: 'var(--coral)' }}>{realError}</span>
        <button type="button" className="btn-primary" onClick={onRefreshReal}>Retry</button>
      </div>
    );
  }

  if (!vm) return null;

  const maxRuns = Math.max(12, ...vm.recentOversChart.map((o) => o.runs || 0));

  return (
    <div className="crex-desktop-grid">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <section className="crex-live-hero" aria-label="Live scoreboard">
          <div className="crex-hero-top">
            <div
              className="crex-score-side"
              role="status"
              aria-live="polite"
              aria-label={`${vm.batName} ${vm.score}${vm.overs ? ` in ${vm.overs} overs` : ''}, ${vm.callout}`}
            >
              <TeamLogo logoUrl={vm.batLogo} name={vm.batName} short={vm.batShort} size={46} />
              <div>
                <div className="crex-team-code">{vm.batName}</div>
                <div className="crex-score-line tabular">
                  <span className="crex-score-num">{vm.score}</span>
                  {vm.overs ? <span className="crex-overs-num">{vm.overs}</span> : null}
                </div>
              </div>
            </div>

            <div className="crex-slash" aria-hidden="true" />

            <div className="crex-callout-side">
              <div className="crex-callout-text">{vm.callout}</div>
              <div className="crex-callout-sub tabular">Updated {lastPollSec}s ago</div>
            </div>
          </div>

          <div className="crex-rate-bar tabular">
            <span>{vm.crr !== null ? <>CRR: <strong>{vm.crr}</strong></> : <strong>Live score</strong>}</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              {vm.target ? <span>Target: <strong>{vm.target}</strong></span> : null}
              {vm.rrr !== null && vm.rrr !== undefined ? <span>RRR: <strong>{Number(vm.rrr).toFixed(2)}</strong></span> : null}
              {vm.ballsLeft !== null && <span>Balls left: <strong>{vm.ballsLeft}</strong></span>}
              <button
                type="button"
                onClick={onRefreshReal}
                aria-label="Refresh live match"
                disabled={realLoading}
                style={{
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--sky-bright)',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  minHeight: 32,
                  padding: '2px 6px',
                  fontSize: '0.78rem',
                  fontWeight: 700
                }}
              >
                <RefreshCw size={13} className={realLoading ? 'spin-icon' : ''} aria-hidden="true" />
                Sync
              </button>
            </div>
          </div>

          {vm.limitedDetails ? (
            <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div className="mc-team-row">
                  <span className="mc-team-id">
                    <TeamLogo logoUrl={vm.batLogo} name={vm.batName} short={vm.batShort} size={30} />
                    <span className="mc-team-name active">{vm.batName}</span>
                  </span>
                  <span className="mc-score live-num tabular" style={{ fontSize: '1.35rem' }}>{vm.score}</span>
                </div>
                <div className="mc-team-row">
                  <span className="mc-team-id">
                    <TeamLogo logoUrl={vm.bowlLogo} name={vm.bowlName} short={vm.bowlShort} size={30} />
                    <span className="mc-team-name">{vm.bowlName}</span>
                  </span>
                  {vm.inningsList?.[1] ? (
                    <span className="mc-score tabular" style={{ fontSize: '1.25rem' }}>
                      {vm.inningsList[1].runs}-{vm.inningsList[1].wickets}
                    </span>
                  ) : (
                    <span className="mc-yet">Yet to bat</span>
                  )}
                </div>
              </div>
              <div style={{ fontSize: '0.8rem', color: 'var(--cream)', fontWeight: 600 }}>{vm.status}</div>
              {vm.cricinfoUrl && (
                <a href={vm.cricinfoUrl} target="_blank" rel="noopener noreferrer" className="btn-primary" style={{ textDecoration: 'none', alignSelf: 'flex-start' }}>
                  Full scorecard
                  <ExternalLink size={14} aria-hidden="true" />
                  <span className="sr-only">(opens in new tab)</span>
                </a>
              )}
            </div>
          ) : (
            <>
              <div className="crex-over-strip">
                <span className="crex-over-tag">{vm.overLabel}</span>
                {vm.overBalls.map((b) => (
                  <span key={b.key} className={ballDotClass(b.label, b.isWicket, b.isExtra)}>{b.label}</span>
                ))}
                <span className="crex-over-sum tabular">= {vm.overSum}</span>
                <button
                  type="button"
                  onClick={() => onChangeSubTab('graphs')}
                  aria-label="View runs per over graph"
                  style={{
                    marginLeft: 'auto',
                    border: 'none',
                    background: 'transparent',
                    color: 'var(--text-muted)',
                    fontSize: '0.78rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 2,
                    minHeight: 32,
                    padding: '2px 4px'
                  }}
                >
                  <span>Overs</span>
                  <ChevronRight size={14} aria-hidden="true" />
                </button>
              </div>

              <div className="crex-winprob">
                <div className="crex-winprob-top">
                  <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    <Info size={13} aria-hidden="true" /> Win estimate (run-rate model)
                  </span>
                </div>
                <div className="crex-winprob-nums tabular">
                  <div className="crex-wp-team">
                    <span className="crex-wp-code">{vm.batShort}</span>
                    <span className="crex-wp-pct">{vm.winPctA}%</span>
                  </div>
                  <div
                    className="crex-wp-track"
                    role="img"
                    aria-label={`Win estimate: ${vm.batShort} ${vm.winPctA}%, ${vm.bowlShort} ${vm.winPctB}%`}
                  >
                    <div className="crex-wp-fill-a" style={{ width: `${vm.winPctA}%` }} />
                    <div className="crex-wp-fill-b" style={{ width: `${vm.winPctB}%` }} />
                  </div>
                  <div className="crex-wp-team" style={{ alignItems: 'flex-end' }}>
                    <span className="crex-wp-code">{vm.bowlShort}</span>
                    <span className="crex-wp-pct">{vm.winPctB}%</span>
                  </div>
                </div>
              </div>

              <div className="crex-table-section">
                <table className="crex-table" aria-label="Current batters">
                  <thead>
                    <tr>
                      <th scope="col">Batter</th>
                      <th scope="col" className="num">R (B)</th>
                      <th scope="col" className="num">4s</th>
                      <th scope="col" className="num">6s</th>
                      <th scope="col" className="num">SR</th>
                    </tr>
                  </thead>
                  <tbody>
                    {vm.batters.map((b) => (
                      <tr key={b.name}>
                        <td className="player-cell">
                          {b.name}
                          {b.isStriker ? (
                            <>
                              <span aria-hidden="true"> *</span>
                              <span className="sr-only"> (on strike)</span>
                            </>
                          ) : null}
                        </td>
                        <td className="num tabular runs-bold">{b.runs} ({b.balls})</td>
                        <td className="num tabular">{b.fours}</td>
                        <td className="num tabular">{b.sixes}</td>
                        <td className="num tabular">{b.sr}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="crex-table-section">
                <table className="crex-table" aria-label="Current bowlers">
                  <thead>
                    <tr>
                      <th scope="col">Bowler</th>
                      <th scope="col" className="num">W-R</th>
                      <th scope="col" className="num">Overs</th>
                      <th scope="col" className="num">Econ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {vm.bowlers.map((bw) => (
                      <tr key={bw.name}>
                        <td className="player-cell">{bw.name}</td>
                        <td className="num tabular runs-bold">{bw.figures}</td>
                        <td className="num tabular">{bw.overs}</td>
                        <td className="num tabular">{bw.econ}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>

        {subTab === 'graphs' && (
          <section className="panel" aria-label="Runs per over chart">
            <div className="panel-header">
              <h3 className="panel-title">
                <BarChart3 size={16} color="var(--sky)" aria-hidden="true" /> Runs per over
              </h3>
              <span
                className="source-badge"
                style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: '0.72rem' }}
              >
                <span
                  style={{ width: 7, height: 7, borderRadius: '50%', background: 'var(--coral)', display: 'inline-block' }}
                  aria-hidden="true"
                />
                Wicket over
              </span>
            </div>
            <div className="panel-body">
              {vm.recentOversChart.length === 0 ? (
                <div className="state-box">No over breakdown available yet.</div>
              ) : (
                <div
                  style={{ display: 'flex', alignItems: 'flex-end', gap: 10, height: 180, paddingTop: 22, overflowX: 'auto' }}
                  role="list"
                  aria-label="Recent overs runs breakdown"
                >
                  {vm.recentOversChart.map((ov) => {
                    const h = Math.max(8, Math.round((ov.runs / maxRuns) * 130));
                    const bg = ov.wickets > 0 ? 'var(--coral)' : ov.runs >= 11 ? 'var(--amber)' : 'var(--sky-fill)';
                    const barLabel = `Over ${ov.over}: ${ov.runs} ${ov.runs === 1 ? 'run' : 'runs'}${
                      ov.wickets > 0 ? `, ${ov.wickets} ${ov.wickets === 1 ? 'wicket' : 'wickets'}` : ''
                    }`;
                    return (
                      <div
                        key={ov.over}
                        role="listitem"
                        aria-label={barLabel}
                        title={barLabel}
                        style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', minWidth: 30, flex: 1 }}
                      >
                        {ov.wickets > 0 && (
                          <div
                            style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--coral)', marginBottom: 4 }}
                            aria-hidden="true"
                          />
                        )}
                        <span className="tabular" style={{ fontSize: '0.72rem', fontWeight: 700, marginBottom: 3 }} aria-hidden="true">
                          {ov.runs}
                        </span>
                        <div style={{ width: '100%', maxWidth: 32, height: h, background: bg, borderRadius: '6px 6px 2px 2px' }} aria-hidden="true" />
                        <span className="tabular" style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: 5 }} aria-hidden="true">
                          Ov {ov.over}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        )}

        {subTab === 'ask' && (
          <section className="panel" aria-label="Match Q&A">
            <div className="panel-header">
              <h3 className="panel-title">
                <MessageCircleQuestion size={16} color="var(--sky)" aria-hidden="true" /> Match Q&A
              </h3>
              <span className="source-badge">Live data only</span>
            </div>
            <div className="messages-scroll" aria-live="polite">
              {qaList.length === 0 ? (
                <div className="state-box">Ask about the current score, batters, bowlers, run rate, or latest delivery.</div>
              ) : (
                qaList.map((it) => (
                  <React.Fragment key={it.id}>
                    <div className="ask-question">{it.question}</div>
                    <div className={`ask-answer ${it.refused ? 'refused' : ''}`}>{it.answer}</div>
                  </React.Fragment>
                ))
              )}
              {asking && (
                <div style={{ fontSize: '0.78rem', color: 'var(--sky)' }} role="status">
                  Checking live match data...
                </div>
              )}
            </div>
            <form className="composer" onSubmit={submitQuestion}>
              <input
                className="input"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Ask about this live match..."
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
        )}
      </div>

      {/* RIGHT RAIL: Real Live Commentary */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <section className="panel" aria-label="Live commentary">
          <div className="panel-header">
            <h3 className="panel-title">Live commentary</h3>
            {vm.cricinfoUrl && (
              <a
                href={vm.cricinfoUrl}
                target="_blank"
                rel="noopener noreferrer"
                style={{ fontSize: '0.76rem', color: 'var(--sky-bright)', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 4, fontWeight: 600 }}
              >
                Scorecard
                <ExternalLink size={12} aria-hidden="true" />
                <span className="sr-only">(opens in new tab)</span>
              </a>
            )}
          </div>
          <div className="feed-list" style={{ maxHeight: 500 }} role="log" aria-live="polite" aria-label="Live ball-by-ball commentary">
            {(realDetail?.commentary || []).length === 0 ? (
              <div className="state-box">No ball-by-ball commentary yet.</div>
            ) : (
              (realDetail?.commentary || []).map((c) => (
                <article key={c.id} className={`feed-item ${c.isWicket ? 'wicket-row' : c.isSix ? 'six-row' : c.isFour ? 'boundary-row' : ''}`}>
                  <div className="feed-left">
                    <span
                      className={ballDotClass(c.isWicket ? 'W' : c.isSix ? '6' : c.isFour ? '4' : '•', c.isWicket, false)}
                      style={{ width: 26, height: 26, fontSize: '0.68rem' }}
                      aria-label={c.isWicket ? 'Wicket' : c.isSix ? 'Six' : c.isFour ? 'Four' : c.event || 'Dot ball'}
                    >
                      {c.isWicket ? 'W' : c.isSix ? '6' : c.isFour ? '4' : c.event?.replace(/\s*runs?|\s*run/i, '').slice(0, 2) || '•'}
                    </span>
                    <span className="feed-over tabular">{c.oversActual}</span>
                  </div>
                  <div className="feed-content">
                    <div className="feed-desc" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: 6 }}>
                      <strong>{c.players}</strong>
                      <span style={{ color: 'var(--text-soft)' }}>{c.event}</span>
                    </div>
                    {c.dismissal && <div style={{ color: 'var(--coral)', fontWeight: 700, fontSize: '0.78rem' }}>{c.dismissal}</div>}
                    {c.text && <div style={{ color: 'var(--text-muted)', fontSize: '0.8rem', lineHeight: 1.45 }}>{c.text}</div>}
                  </div>
                </article>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
