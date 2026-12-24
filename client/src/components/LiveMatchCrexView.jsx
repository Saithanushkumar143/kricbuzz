import React, { useMemo, useState } from 'react';
import { BarChart3, ExternalLink, Info, RefreshCw, Send, Sparkles } from 'lucide-react';
import { apiRequest } from '../api.js';
import LiveFeed from './LiveFeed.jsx';
import StatsPanel from './StatsPanel.jsx';
import PredictionsPanel from './PredictionsPanel.jsx';
import AskMatchPanel from './AskMatchPanel.jsx';

function getFlagClass(code) {
  const known = ['IND', 'SL', 'AUS', 'BLR', 'CHE', 'REN', 'HUR'];
  return known.includes(code) ? `flag-${code}` : 'flag-DEFAULT';
}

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
  kind, // 'real' | 'sim'
  subTab, // 'live' | 'commentary' | 'scorecard' | 'graphs' | 'predict' | 'ask'
  onChangeSubTab,
  // Real props
  realDetail,
  realLoading,
  realError,
  lastPollSec,
  onRefreshReal,
  // Sim props
  simMatchId,
  simScorecard,
  simBalls,
  simLoading,
  simError,
  simSummaries,
  user,
  predictionData,
  leaderboard,
  onPredictionSubmitted,
  onRequireAuth
}) {
  const [realQ, setRealQ] = useState('');
  const [realAsking, setRealAsking] = useState(false);
  const [realQA, setRealQA] = useState([]);

  // Normalize active view model for both REAL & SIM matches
  const vm = useMemo(() => {
    if (kind === 'real' && realDetail) {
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
          ? 'RESULT'
          : lastComm?.isWicket
          ? 'WICKET!'
          : lastComm?.isSix
          ? 'SIX!'
          : lastComm?.isFour
          ? 'FOUR!'
          : a
          ? 'LIVE'
          : 'SCHEDULED';

      const winA = a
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
        bowlName: a?.bowlingTeam || realDetail.team2.name,
        bowlShort: a?.bowlingShort || realDetail.team2.short,
        inningsList: realDetail.innings || [],
        score: a ? `${a.runs}-${a.wickets}` : '—',
        overs: a?.overs || '',
        crr: a && a.runRate !== null && a.runRate !== undefined ? Number(a.runRate).toFixed(2) : null,
        ballsLeft: a?.remainingBalls ?? null,
        target: a?.target || null,
        rrr: a?.requiredRunRate ?? null,
        limitedDetails: Boolean(realDetail.limitedDetails),
        callout,
        calloutSub: realDetail.status,
        overLabel: latestOver ? `Over ${latestOver.over}` : 'Current Over',
        overBalls: (latestOver?.balls || []).map((b, i) => ({
          key: `${b.over}-${b.ballNum}-${i}`,
          label: b.label,
          isWicket: b.isWicket,
          isExtra: b.isExtra
        })),
        overSum: overRuns,
        prevOver: recentOvers.length > 1 ? recentOvers[recentOvers.length - 2] : null,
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
        partnership: null,
        lastWkt: null,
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
    }

    if (kind === 'sim' && simScorecard) {
      const a = simScorecard.activeInnings;
      const innObj = simScorecard.innings?.[(simScorecard.currentInnings || 1) - 1] || simScorecard.innings?.[0];
      const overSummaries = innObj?.overSummaries || [];
      const curOv = overSummaries[overSummaries.length - 1] || null;
      const prevOv = overSummaries.length > 1 ? overSummaries[overSummaries.length - 2] : null;
      const lastBall = simScorecard.lastBall;
      const callout =
        simScorecard.phase === 'completed'
          ? 'FINAL'
          : lastBall?.isWicket
          ? 'WICKET!'
          : lastBall?.runsBatter === 6
          ? 'SIX!'
          : lastBall?.runsBatter === 4
          ? 'FOUR!'
          : 'LIVE';

      const winA = estimateWinProbability({
        runs: a.runs,
        wickets: a.wickets,
        runRate: a.runRate,
        target: simScorecard.target,
        remainingBalls: simScorecard.remainingBalls,
        requiredRunRate: simScorecard.requiredRunRate,
        battingFirst: !simScorecard.target
      });

      const lastFow = innObj?.fallOfWickets?.[innObj.fallOfWickets.length - 1];
      const batters = [a.striker, a.nonStriker].filter(Boolean).map((b) => ({
        name: b.name,
        isStriker: b.isStriker,
        runs: b.runs,
        balls: b.balls,
        fours: b.fours,
        sixes: b.sixes,
        sr: Number(b.strikeRate || 0).toFixed(1)
      }));

      return {
        title: simScorecard.title,
        venue: simScorecard.venue,
        status: simScorecard.resultText || `Seq #${simScorecard.lastSeq} · Live Sim`,
        batName: a.battingTeam,
        batShort: a.battingShort,
        bowlName: a.bowlingTeam,
        bowlShort: a.bowlingShort,
        inningsList: simScorecard.innings || [],
        limitedDetails: false,
        score: `${a.runs}-${a.wickets}`,
        overs: a.overs,
        crr: Number(a.runRate || 0).toFixed(2),
        ballsLeft: simScorecard.remainingBalls,
        target: simScorecard.target,
        rrr: simScorecard.requiredRunRate,
        callout,
        calloutSub: simScorecard.resultText || `Cycle #${simScorecard.cycle} · Seq #${simScorecard.lastSeq}`,
        overLabel: `Over ${curOv?.over || simScorecard.currentOver}`,
        overBalls: (a.currentOverBalls || []).map((b) => ({
          key: b.seq,
          label: b.label,
          isWicket: b.isWicket,
          isExtra: Boolean(b.extraType)
        })),
        overSum: curOv?.runs || 0,
        prevOver: prevOv ? { over: prevOv.over, sum: prevOv.runs } : null,
        winPctA: winA,
        winPctB: 100 - winA,
        batters,
        bowlers: a.currentBowler
          ? [
              {
                name: a.currentBowler.name,
                figures: `${a.currentBowler.wickets}-${a.currentBowler.runs}`,
                overs: a.currentBowler.overs,
                econ: Number(a.currentBowler.economy || 0).toFixed(2)
              }
            ]
          : [],
        partnership: a.currentPartnership ? `${a.currentPartnership.runs} (${a.currentPartnership.balls})` : null,
        lastWkt: lastFow ? `${lastFow.batter} ${lastFow.score}/${lastFow.wicketNumber}` : null,
        cricinfoUrl: null,
        recentOversChart: overSummaries.map((o) => ({ over: o.over, runs: o.runs, wickets: o.wickets }))
      };
    }

    return null;
  }, [kind, realDetail, simScorecard]);

  async function submitRealAsk(rawQ) {
    const q = String(rawQ || '').trim();
    if (!q || !realDetail?.matchId) return;
    setRealAsking(true);
    setRealQ('');
    try {
      const res = await apiRequest(`/api/world-matches/${realDetail.matchId}/ask`, {
        method: 'POST',
        body: { question: q }
      });
      setRealQA((p) => [...p, { id: `${Date.now()}`, question: q, answer: res.answer, refused: res.refused }]);
    } catch (err) {
      setRealQA((p) => [...p, { id: `${Date.now()}`, question: q, answer: err.message, refused: true }]);
    } finally {
      setRealAsking(false);
    }
  }

  if ((kind === 'real' && realLoading && !realDetail) || (kind === 'sim' && simLoading && !simScorecard)) {
    return (
      <div className="state-box">
        <div className="spinner" />
        <span>Loading live match data...</span>
      </div>
    );
  }

  if (kind === 'real' && realError && !realDetail) {
    return (
      <div className="state-box" role="alert">
        <span style={{ color: 'var(--coral)' }}>{realError}</span>
        <button type="button" className="btn-primary" onClick={onRefreshReal}>Retry Live Feed</button>
      </div>
    );
  }

  if (!vm) return null;

  const maxRuns = Math.max(12, ...vm.recentOversChart.map((o) => o.runs || 0));

  return (
    <div className="crex-desktop-grid">
      {/* PRIMARY COLUMN */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {/* HERO CARD (Screenshot 2 exact signature!) */}
        <section className="crex-live-hero" aria-label="Live scoreboard" aria-live="polite">
          <div className="crex-hero-top">
            <div className="crex-score-side">
              <span className={`crex-big-flag ${getFlagClass(vm.batShort)}`} aria-hidden="true">{vm.batShort}</span>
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
              <div className="crex-callout-sub">
                {kind === 'real' ? `Updated ${lastPollSec}s ago` : vm.calloutSub}
              </div>
            </div>
          </div>

          {/* CRR & Balls Left Strip */}
          <div className="crex-rate-bar tabular">
            <span>
              {vm.crr !== null ? (
                <>CRR: <strong>{vm.crr}</strong></>
              ) : (
                <strong>Live RSS Score</strong>
              )}
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              {vm.target ? <span>Target: <strong>{vm.target}</strong></span> : null}
              {vm.rrr !== null && vm.rrr !== undefined ? <span>RRR: <strong>{Number(vm.rrr).toFixed(2)}</strong></span> : null}
              {vm.ballsLeft !== null && <span>Balls left: <strong>{vm.ballsLeft}</strong></span>}
              {kind === 'real' && vm.cricinfoUrl && (
                <a
                  href={vm.cricinfoUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ color: 'var(--cream)', fontSize: '0.75rem', fontWeight: 700, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                >
                  Full Scorecard <ExternalLink size={12} />
                </a>
              )}
              {kind === 'real' && (
                <button
                  type="button"
                  onClick={onRefreshReal}
                  style={{ border: 'none', background: 'transparent', color: 'var(--sky-bright)', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: '0.76rem', fontWeight: 700 }}
                  title="Refresh live score"
                >
                  <RefreshCw size={12} className={realLoading ? 'spin-icon' : ''} /> Sync
                </button>
              )}
            </div>
          </div>

          {vm.limitedDetails ? (
            <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 12, background: 'var(--bg-card)' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div className="mc-team-row">
                  <span className="mc-team-id">
                    <span className={`mc-flag ${getFlagClass(vm.batShort)}`} aria-hidden="true">{vm.batShort}</span>
                    <span className="mc-team-name active">{vm.batName}</span>
                  </span>
                  <span className="mc-score live-num tabular" style={{ fontSize: '1.35rem' }}>{vm.score}</span>
                </div>
                <div className="mc-team-row">
                  <span className="mc-team-id">
                    <span className={`mc-flag ${getFlagClass(vm.bowlShort)}`} aria-hidden="true">{vm.bowlShort}</span>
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

              <div style={{ fontSize: '0.8rem', color: 'var(--cream)', fontWeight: 600 }}>
                {vm.status}
              </div>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', paddingTop: 4, borderTop: '1px solid var(--border-soft)' }}>
                {vm.cricinfoUrl && (
                  <a
                    href={vm.cricinfoUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-primary"
                    style={{ textDecoration: 'none' }}
                  >
                    Full Scorecard <ExternalLink size={14} />
                  </a>
                )}
                <button type="button" className="btn-secondary" onClick={onRefreshReal} disabled={realLoading}>
                  <RefreshCw size={13} className={realLoading ? 'spin-icon' : ''} /> Refresh Score
                </button>
              </div>
              <div style={{ fontSize: '0.72rem', color: 'var(--text-dim)' }}>
                Live score auto-updates every 8s via ESPNcricinfo RSS.
              </div>
            </div>
          ) : (
            <>
              {/* Over Ball Bubbles Strip */}
              <div className="crex-over-strip">
                <span className="crex-over-tag">{vm.overLabel}</span>
                {vm.overBalls.length === 0 ? (
                  <span style={{ fontSize: '0.78rem', color: 'var(--text-dim)' }}>Waiting for ball...</span>
                ) : (
                  vm.overBalls.map((b) => (
                    <span key={b.key} className={ballDotClass(b.label, b.isWicket, b.isExtra)}>
                      {b.label}
                    </span>
                  ))
                )}
                <span className="crex-over-sum tabular">= {vm.overSum}</span>
                <button
                  type="button"
                  onClick={() => onChangeSubTab('graphs')}
                  style={{ marginLeft: 'auto', border: 'none', background: 'transparent', color: 'var(--text-muted)', fontSize: '0.78rem', fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap' }}
                >
                  Overs &rsaquo;
                </button>
              </div>

              {/* Realtime Win % Bar */}
              <div className="crex-winprob">
                <div className="crex-winprob-top">
                  <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: 5, margin: '0 auto' }}>
                    <Info size={12} /> Realtime Win % <span style={{ color: 'var(--text-dim)' }}>(Run-rate model)</span>
                  </span>
                </div>
                <div className="crex-winprob-nums tabular">
                  <div className="crex-wp-team">
                    <span className="crex-wp-code">{vm.batShort}</span>
                    <span className="crex-wp-pct">{vm.winPctA}%</span>
                  </div>
                  <div className="crex-wp-track">
                    <div className="crex-wp-fill-a" style={{ width: `${vm.winPctA}%` }} />
                    <div className="crex-wp-fill-b" style={{ width: `${vm.winPctB}%` }} />
                  </div>
                  <div className="crex-wp-team" style={{ alignItems: 'flex-end' }}>
                    <span className="crex-wp-code">{vm.bowlShort}</span>
                    <span className="crex-wp-pct">{vm.winPctB}%</span>
                  </div>
                </div>
              </div>

              {/* Batter Table */}
              <div className="crex-table-section">
                <table className="crex-table">
                  <thead>
                    <tr>
                      <th>Batter</th>
                      <th className="num">R (B)</th>
                      <th className="num">4s</th>
                      <th className="num">6s</th>
                      <th className="num">SR</th>
                    </tr>
                  </thead>
                  <tbody>
                    {vm.batters.length === 0 ? (
                      <tr>
                        <td colSpan={5} style={{ textAlign: 'center', color: 'var(--text-dim)', padding: 14 }}>
                          Batters updating...
                        </td>
                      </tr>
                    ) : (
                      vm.batters.map((b) => (
                        <tr key={b.name}>
                          <td className="player-cell">
                            {b.name} {b.isStriker && <span aria-label="on strike" style={{ marginLeft: 4 }}>🏏</span>}
                          </td>
                          <td className="num tabular runs-bold">{b.runs} ({b.balls})</td>
                          <td className="num tabular">{b.fours}</td>
                          <td className="num tabular">{b.sixes}</td>
                          <td className="num tabular">{b.sr}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>

                {(vm.partnership || vm.lastWkt) && (
                  <div className="crex-pship-row tabular">
                    <span className="crex-pship-link">{vm.partnership ? `P'ship: ${vm.partnership} ›` : ''}</span>
                    <span className="crex-last-wkt">{vm.lastWkt ? `Last wkt: ${vm.lastWkt}` : ''}</span>
                  </div>
                )}
              </div>

              {/* Bowler Table */}
              <div className="crex-table-section">
                <table className="crex-table">
                  <thead>
                    <tr>
                      <th>Bowler</th>
                      <th className="num">W-R</th>
                      <th className="num">Overs</th>
                      <th className="num">Econ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {vm.bowlers.length === 0 ? (
                      <tr>
                        <td colSpan={4} style={{ textAlign: 'center', color: 'var(--text-dim)', padding: 14 }}>
                          Bowlers updating...
                        </td>
                      </tr>
                    ) : (
                      vm.bowlers.map((bw) => (
                        <tr key={bw.name}>
                          <td className="player-cell">{bw.name}</td>
                          <td className="num tabular runs-bold">{bw.figures}</td>
                          <td className="num tabular">{bw.overs}</td>
                          <td className="num tabular">{bw.econ}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>

        {/* Sub-tab Specific Views */}
        {subTab === 'scorecard' && kind === 'sim' && (
          <div className="panel">
            <div className="panel-header">
              <h3 className="panel-title">Full Match Scorecard</h3>
            </div>
            <StatsPanel scorecard={simScorecard} summaries={simSummaries} />
          </div>
        )}

        {subTab === 'graphs' && (
          <section className="panel">
            <div className="panel-header">
              <h3 className="panel-title"><BarChart3 size={16} color="var(--sky)" /> Runs per Over Graph</h3>
              <span className="source-badge">Red dot = wicket</span>
            </div>
            <div className="panel-body">
              {vm.recentOversChart.length === 0 ? (
                <div className="state-box">No over data yet.</div>
              ) : (
                <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10, height: 180, paddingTop: 22, overflowX: 'auto' }}>
                  {vm.recentOversChart.map((ov) => {
                    const h = Math.max(8, Math.round((ov.runs / maxRuns) * 130));
                    const bg = ov.wickets > 0 ? 'var(--coral)' : ov.runs >= 11 ? '#7c3aed' : 'var(--sky-fill)';
                    return (
                      <div key={ov.over} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', minWidth: 30, flex: 1 }}>
                        {ov.wickets > 0 && (
                          <div style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--coral)', marginBottom: 4 }} />
                        )}
                        <span className="tabular" style={{ fontSize: '0.72rem', fontWeight: 700, marginBottom: 3 }}>{ov.runs}</span>
                        <div style={{ width: '100%', maxWidth: 32, height: h, background: bg, borderRadius: '6px 6px 2px 2px' }} />
                        <span className="tabular" style={{ fontSize: '0.7rem', color: 'var(--text-dim)', marginTop: 5 }}>Ov {ov.over}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        )}

        {subTab === 'commentary' && (
          <section className="panel">
            <div className="panel-header">
              <h3 className="panel-title">Ball-by-Ball Commentary</h3>
              {vm.cricinfoUrl && (
                <a href={vm.cricinfoUrl} target="_blank" rel="noopener noreferrer" style={{ fontSize: '0.74rem', color: 'var(--sky-bright)', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  ESPNcricinfo <ExternalLink size={12} />
                </a>
              )}
            </div>
            {kind === 'sim' ? (
              <LiveFeed balls={simBalls} loading={simLoading} error={simError} />
            ) : (
              <div className="feed-list">
                {(realDetail?.commentary || []).map((c) => (
                  <article key={c.id} className={`feed-item ${c.isWicket ? 'wicket-row' : c.isSix ? 'six-row' : c.isFour ? 'boundary-row' : ''}`}>
                    <div className="feed-left">
                      <span className={ballDotClass(c.isWicket ? 'W' : c.isSix ? '6' : c.isFour ? '4' : c.event?.slice(0, 2) || '•', c.isWicket, false)} style={{ width: 28, height: 28, fontSize: '0.7rem' }}>
                        {c.isWicket ? 'W' : c.isSix ? '6' : c.isFour ? '4' : c.event?.replace(/\s*runs?|\s*run/i, '').slice(0, 2) || '•'}
                      </span>
                      <span className="feed-over tabular">{c.oversActual}</span>
                    </div>
                    <div className="feed-content">
                      <div className="feed-desc"><strong>{c.players}</strong> — {c.event}</div>
                      {c.dismissal && <div style={{ color: 'var(--coral)', fontWeight: 700, fontSize: '0.78rem' }}>{c.dismissal}</div>}
                      {c.text && <div style={{ color: 'var(--text-muted)', fontSize: '0.82rem' }}>{c.text}</div>}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}

        {subTab === 'predict' && (
          <PredictionsPanel
            matchId={simMatchId}
            user={user}
            predictionData={predictionData}
            leaderboard={leaderboard}
            onPredictionSubmitted={onPredictionSubmitted}
            onRequireAuth={onRequireAuth}
          />
        )}

        {subTab === 'ask' && (
          <section className="panel">
            <div className="panel-header">
              <h3 className="panel-title"><Sparkles size={16} color="var(--purple)" /> Ask This Match</h3>
              <span className="source-badge">{kind === 'real' ? 'Live Feed' : 'SQLite Facts'}</span>
            </div>
            {kind === 'sim' ? (
              <AskMatchPanel matchId={simMatchId} />
            ) : (
              <>
                <div className="chips-row">
                  {['Who is batting right now?', 'Who is bowling?', 'What is the run rate?', 'What happened on the last ball?'].map((s) => (
                    <button key={s} type="button" className="chip" onClick={() => submitRealAsk(s)}>{s}</button>
                  ))}
                </div>
                <div className="messages-scroll">
                  {realQA.length === 0 ? (
                    <div className="state-box">Ask anything grounded strictly in this live match feed.</div>
                  ) : (
                    realQA.map((it) => (
                      <React.Fragment key={it.id}>
                        <div className="ask-question">{it.question}</div>
                        <div className={`ask-answer ${it.refused ? 'refused' : ''}`}>{it.answer}</div>
                      </React.Fragment>
                    ))
                  )}
                </div>
                <form className="composer" onSubmit={(e) => { e.preventDefault(); submitRealAsk(realQ); }}>
                  <input className="input" value={realQ} onChange={(e) => setRealQ(e.target.value)} placeholder="Ask about this live match..." disabled={realAsking} />
                  <button className="btn-primary" type="submit" disabled={realAsking || !realQ.trim()}><Send size={15} /></button>
                </form>
              </>
            )}
          </section>
        )}
      </div>

      {/* RIGHT RAIL (Commentary always handy beside hero on desktop!) */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <section className="panel">
          <div className="panel-header">
            <h3 className="panel-title">Latest Commentary</h3>
            <span className="live-chip"><span className="dot" /> {kind === 'real' ? 'REAL' : 'WS'}</span>
          </div>
          {kind === 'sim' ? (
            <LiveFeed balls={simBalls.slice(-14)} loading={simLoading} error={simError} />
          ) : (
            <div className="feed-list" style={{ maxHeight: 460 }}>
              {(realDetail?.commentary || []).slice(0, 12).map((c) => (
                <article key={c.id} className={`feed-item ${c.isWicket ? 'wicket-row' : c.isSix ? 'six-row' : c.isFour ? 'boundary-row' : ''}`}>
                  <div className="feed-left">
                    <span className={ballDotClass(c.isWicket ? 'W' : c.isSix ? '6' : c.isFour ? '4' : '•', c.isWicket, false)} style={{ width: 26, height: 26, fontSize: '0.68rem' }}>
                      {c.isWicket ? 'W' : c.isSix ? '6' : c.isFour ? '4' : c.event?.replace(/\s*runs?|\s*run/i, '').slice(0, 2) || '•'}
                    </span>
                    <span className="feed-over tabular">{c.oversActual}</span>
                  </div>
                  <div className="feed-content">
                    <div className="feed-desc"><strong>{c.players}</strong> — {c.event}</div>
                    {c.text && <div style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>{c.text}</div>}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
