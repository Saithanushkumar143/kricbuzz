import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Calendar,
  ChevronRight,
  Cloud,
  ExternalLink,
  History,
  Info,
  MapPin,
  MessageCircleQuestion,
  RefreshCw,
  Send,
  ShieldCheck,
  Users
} from 'lucide-react';
import { apiRequest } from '../api.js';
import TeamLogo from './TeamLogo.jsx';

function parseBallRuns(b) {
  const lbl = String(b?.label || '').trim().toUpperCase();
  if (!lbl || lbl === '•' || lbl === 'W') return 0;
  if (lbl === 'WD' || lbl === 'NB') return 1;
  const numMatch = lbl.match(/(\d+)/);
  if (numMatch) {
    const n = parseInt(numMatch[1], 10);
    if (/(WD|NB)$/.test(lbl)) return Number.isNaN(n) ? 1 : n + 1;
    return Number.isNaN(n) ? 0 : n;
  }
  return b?.isExtra ? 1 : 0;
}

function isNonLegalDelivery(b) {
  if (!b) return false;
  if (b.isWide || b.isNoBall || b.countsAsLegal === false) return true;
  const upper = String(b.label || '').toUpperCase();
  return /WD|NB/.test(upper);
}

/**
 * Always returns at least 6 ball holders when an over starts.
 * Every wide or no-ball adds an extra holder beyond 6 so legal remaining slots stay visible.
 */
function buildOverHolders(balls = []) {
  const list = Array.isArray(balls) ? balls : [];
  const extraCount = list.filter(isNonLegalDelivery).length;
  const totalSlots = Math.max(6 + extraCount, list.length);
  const holders = [];

  for (let i = 0; i < totalSlots; i += 1) {
    const b = list[i];
    if (b) {
      const lbl = String(b.label || '•').trim();
      const upper = lbl.toUpperCase();
      let kind = 'run';
      if (b.isWicket || upper === 'W') kind = 'wicket';
      else if (b.isSix || upper === '6') kind = 'six';
      else if (b.isFour || upper === '4') kind = 'four';
      else if (b.isWide || b.isNoBall || b.isLegBye || b.isBye || b.isExtra || /WD|NB|LB|\d*B$/.test(upper)) kind = 'extra';
      else if (lbl === '•' || lbl === '0' || lbl === '') kind = 'dot';

      const ariaLabel =
        kind === 'wicket'
          ? 'Wicket'
          : kind === 'six'
          ? 'Six'
          : kind === 'four'
          ? 'Four'
          : b.isWide || /WD/.test(upper)
          ? `Wide (${lbl})`
          : b.isNoBall || /NB/.test(upper)
          ? `No ball (${lbl})`
          : b.isLegBye || /LB/.test(upper)
          ? `Leg bye (${lbl})`
          : kind === 'dot'
          ? 'Dot ball'
          : `${lbl} ${lbl === '1' ? 'run' : 'runs'}`;

      holders.push({
        key: `${b.over || 0}-${b.ballNum || i}-${i}`,
        label: lbl || '•',
        kind,
        filled: true,
        ariaLabel
      });
    } else {
      holders.push({
        key: `empty-${i}`,
        label: '',
        kind: 'empty',
        filled: false,
        ariaLabel: `Ball ${i + 1} pending`
      });
    }
  }
  return holders;
}

function ballDotClass(label, isWicket, isExtra) {
  const l = String(label || '').toUpperCase();
  if (isWicket || l === 'W') return 'crex-ball-dot wicket';
  if (l === '6') return 'crex-ball-dot six';
  if (l === '4') return 'crex-ball-dot four';
  if (isExtra || /WD|NB|LB|\d*B$/.test(l)) return 'crex-ball-dot extra';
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

function formatDateText(raw) {
  if (!raw) return '';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return String(raw);
  return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

function getCurrentOverNumber(oversDisplay, latestOverObj) {
  if (latestOverObj?.over > 0) return latestOverObj.over;
  const parts = String(oversDisplay || '').split('.');
  const completed = parseInt(parts[0], 10);
  if (!Number.isNaN(completed)) {
    const balls = parseInt(parts[1] || '0', 10);
    return balls > 0 ? completed + 1 : Math.max(1, completed);
  }
  return 1;
}

const QUICK_QUESTIONS = [
  'Who is batting right now?',
  'Who is bowling?',
  'What is the run rate?',
  'What happened on the last ball?',
  'What is the score?'
];

function OverHoldersStrip({ balls, label }) {
  const holders = useMemo(() => buildOverHolders(balls), [balls]);
  return (
    <div className="over-holders-wrap" role="list" aria-label={label || 'Balls in over'}>
      {holders.map((h) => (
        <span
          key={h.key}
          role="listitem"
          className={`over-holder ${h.kind}`}
          aria-label={h.ariaLabel}
          title={h.ariaLabel}
        >
          {h.filled ? h.label : ''}
        </span>
      ))}
    </div>
  );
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
  const [askCooldown, setAskCooldown] = useState(0);
  const [askError, setAskError] = useState('');

  useEffect(() => {
    if (askCooldown <= 0) {
      setAskError('');
      return undefined;
    }
    const t = setTimeout(() => setAskCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(t);
  }, [askCooldown]);
  const [selectedInnIdx, setSelectedInnIdx] = useState(0);
  const oversScrollRef = useRef(null);

  useEffect(() => {
    setQaList([]);
    setSelectedInnIdx(0);
  }, [realDetail?.matchId]);

  const vm = useMemo(() => {
    if (!realDetail) return null;
    const a = realDetail.activeInnings;
    const batters = realDetail.batters || [];
    const bowlers = realDetail.bowlers || [];
    const recentOvers = realDetail.recentOvers || [];
    const latestOver = recentOvers[recentOvers.length - 1] || null;
    const overBalls = latestOver?.balls || [];
    const overRuns = overBalls.reduce((sum, b) => sum + parseBallRuns(b), 0);
    const overNum = getCurrentOverNumber(a?.overs, latestOver);

    const lastComm = realDetail.commentary?.[0];
    const latestBall = realDetail.latestBall || null;
    const callout =
      realDetail.state === 'result'
        ? 'Result'
        : latestBall?.text
        ? latestBall.text
        : lastComm?.isWicket
        ? 'Wicket'
        : lastComm?.isSix
        ? 'Six'
        : lastComm?.isFour
        ? 'Four'
        : a
        ? 'Live'
        : 'Scheduled';

    const pred = realDetail.prediction;
    const detailId = String(realDetail.matchId || realDetail.id || '');
    const hasInternetPrediction = Boolean(
      pred?.available && detailId && String(pred.matchId || '') === detailId
    );
    const batShortCode = String(a?.battingShort || realDetail.team1.short || 'T1').toUpperCase();
    const bowlShortCode = String(a?.bowlingShort || realDetail.team2.short || 'T2').toUpperCase();
    let winA = 50;
    let winB = 50;
    let drawPct = 0;
    if (hasInternetPrediction) {
      const t1Short = String(pred.team1Short || '').toUpperCase();
      const t2Short = String(pred.team2Short || '').toUpperCase();
      const batMatchesT2 = t2Short && batShortCode === t2Short && batShortCode !== t1Short;
      winA = batMatchesT2 ? Number(pred.team2Pct ?? 50) : Number(pred.team1Pct ?? 50);
      winB = batMatchesT2 ? Number(pred.team1Pct ?? 50) : Number(pred.team2Pct ?? 50);
      drawPct = Number(pred.drawPct || 0);
    } else if (a && !realDetail.limitedDetails) {
      winA = estimateWinProbability({
        runs: a.runs,
        wickets: a.wickets,
        runRate: a.runRate,
        target: a.target,
        remainingBalls: a.remainingBalls,
        requiredRunRate: a.requiredRunRate,
        battingFirst: !a.target
      });
      winB = 100 - winA;
    }

    // Chronological order (oldest -> current on the right) for horizontal swipe-left timeline
    const timelineOvers = recentOvers
      .slice(-8)
      .map((ov, idx, arr) => ({
        over: ov.over,
        balls: ov.balls || [],
        runs: (ov.balls || []).reduce((acc, b) => acc + parseBallRuns(b), 0),
        wickets: (ov.balls || []).filter((b) => b.isWicket).length,
        isCurrent: idx === arr.length - 1
      }));

    // Reverse chronological for Graphs over summary breakdown (latest 5+)
    const last5Overs = [...timelineOvers].slice(-5).reverse();

    // Build structured scorecard (use realDetail.scorecard if populated, else derive from active innings)
    const scorecard =
      Array.isArray(realDetail.scorecard) && realDetail.scorecard.length > 0
        ? realDetail.scorecard
        : (realDetail.innings || []).map((inn, idx) => ({
            inningsNumber: inn.inningsNumber || idx + 1,
            battingTeam: inn.battingTeam,
            battingShort: inn.battingShort,
            runs: inn.runs,
            wickets: inn.wickets,
            overs: inn.overs,
            runRate: inn.runRate,
            extras: null,
            isCurrent: Boolean(inn.isCurrent),
            batters: inn.isCurrent ? batters : [],
            bowlers: inn.isCurrent ? bowlers : [],
            fallOfWickets: []
          }));

    const info = realDetail.matchInfo || {
      matchLabel: '',
      seriesName: realDetail.seriesName || '',
      format: realDetail.format || '',
      venue: realDetail.venue || '',
      city: '',
      country: '',
      dateText: '',
      toss: '',
      pitchCondition: '',
      weather: '',
      umpires: [],
      playingXI: [],
      headToHead: []
    };

    return {
      title: realDetail.title,
      seriesName: realDetail.seriesName || info.seriesName || '',
      format: realDetail.format || info.format || '',
      venue: realDetail.venue || info.venue || '',
      status: realDetail.status,
      state: realDetail.state,
      team1: realDetail.team1 || { name: 'Team 1', short: 'T1', logoUrl: '' },
      team2: realDetail.team2 || { name: 'Team 2', short: 'T2', logoUrl: '' },
      batName: a?.battingTeam || realDetail.team1.name,
      batShort: String(a?.battingShort || realDetail.team1.short || 'T1').toUpperCase(),
      batLogo: a?.battingLogo || realDetail.team1.logoUrl || '',
      bowlName: a?.bowlingTeam || realDetail.team2.name,
      bowlShort: String(a?.bowlingShort || realDetail.team2.short || 'T2').toUpperCase(),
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
      overLabel: `Over ${overNum}`,
      overBalls,
      overSum: overRuns,
      timelineOvers,
      last5Overs,
      winPctA: winA,
      winPctB: winB,
      drawPct,
      predictionSource: hasInternetPrediction ? pred.source : 'Win estimate',
      hasInternetPrediction,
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
      scorecard,
      info,
      cricinfoUrl: realDetail.cricinfoUrl,
      commentary: realDetail.commentary || [],
      recentOversChart: recentOvers.map((ov) => ({
        over: ov.over,
        runs: (ov.balls || []).reduce((acc, b) => acc + parseBallRuns(b), 0),
        wickets: (ov.balls || []).filter((b) => b.isWicket).length
      }))
    };
  }, [realDetail]);

  async function submitQuestion(rawQ) {
    const q = String(rawQ ?? question).trim();
    if (!q || !realDetail?.matchId || asking || askCooldown > 0) return;
    setAsking(true);
    setAskError('');
    try {
      const res = await apiRequest(`/api/world-matches/${realDetail.matchId}/ask`, {
        method: 'POST',
        body: { question: q }
      });
      setQuestion('');
      setQaList((p) => [
        ...p,
        { id: `${Date.now()}`, question: q, answer: res.answer, refused: res.refused, source: res.source || 'grounded' }
      ]);
    } catch (err) {
      if (err?.status === 429) {
        const waitSec = err.data?.retryAfterSec || 5;
        setAskCooldown(waitSec);
        setAskError(`Too many questions at once. Wait ${waitSec}s to ask again.`);
      } else {
        setQaList((p) => [...p, { id: `${Date.now()}`, question: q, answer: err.message, refused: true }]);
      }
    } finally {
      setAsking(false);
    }
  }

  useEffect(() => {
    if (subTab !== 'live') return;
    const el = oversScrollRef.current;
    if (el) {
      el.scrollLeft = el.scrollWidth;
    }
  }, [subTab, realDetail?.matchId]);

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
  const safeInnIdx = Math.min(selectedInnIdx, Math.max(0, vm.scorecard.length - 1));
  const activeScorecardInn = vm.scorecard[safeInnIdx] || null;

  const showRightRail = subTab === 'live';

  const renderCommentaryList = (maxHeight = 520) => (
    <div className="feed-list" style={{ maxHeight }} role="log" aria-live="polite" aria-label="Live ball-by-ball commentary">
      {vm.commentary.length === 0 ? (
        <div className="state-box">No ball-by-ball commentary published yet.</div>
      ) : (
        vm.commentary.map((c) => (
          <article key={c.id} className={`feed-item ${c.isWicket ? 'wicket-row' : c.isSix ? 'six-row' : c.isFour ? 'boundary-row' : ''}`}>
            <div className="feed-left">
              <span
                className={ballDotClass(c.isWicket ? 'W' : c.isSix ? '6' : c.isFour ? '4' : '•', c.isWicket, false)}
                style={{ width: 28, height: 28, fontSize: '0.7rem' }}
                aria-label={c.isWicket ? 'Wicket' : c.isSix ? 'Six' : c.isFour ? 'Four' : c.event || 'Dot ball'}
              >
                {c.isWicket
                  ? 'W'
                  : c.isSix
                  ? '6'
                  : c.isFour
                  ? '4'
                  : /^no\s*run$/i.test(c.event || '')
                  ? '•'
                  : c.event?.replace(/\s*runs?|\s*run/i, '').trim().slice(0, 3) || '•'}
              </span>
              <span className="feed-over tabular">{c.oversActual}</span>
            </div>
            <div className="feed-content">
              <div className="feed-desc" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: 6 }}>
                <strong>{c.players}</strong>
                <span style={{ color: 'var(--text-soft)' }}>{c.event}</span>
                {c.aiSource === 'gemini' ? (
                  <span style={{ fontSize: '0.66rem', color: 'var(--emerald)', fontWeight: 700, letterSpacing: '0.02em' }}>
                    Gemini
                  </span>
                ) : null}
                {c.speedKph ? (
                  <span className="tabular" style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                    {c.speedKph} kph
                  </span>
                ) : null}
              </div>
              {c.dismissal && <div style={{ color: 'var(--coral)', fontWeight: 700, fontSize: '0.78rem' }}>{c.dismissal}</div>}
              {c.text && <div style={{ color: 'var(--text-muted)', fontSize: '0.8rem', lineHeight: 1.45 }}>{c.text}</div>}
            </div>
          </article>
        ))
      )}
    </div>
  );

  return (
    <div className={showRightRail ? 'crex-desktop-grid' : ''} style={!showRightRail ? { display: 'flex', flexDirection: 'column', gap: 14 } : undefined}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {/* Compact Hero Scoreboard — visible on all match tabs using team shortcuts */}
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
                <div className="crex-team-code" title={vm.batName}>{vm.batShort}</div>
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
            <span>{vm.crr !== null ? <>CRR: <strong>{vm.crr}</strong></> : <strong>{vm.format || 'Live score'}</strong>}</span>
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

          {/* LIVE TAB CONTENT */}
          {subTab === 'live' && (
            vm.limitedDetails ? (
              <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div className="mc-team-row">
                    <span className="mc-team-id">
                      <TeamLogo logoUrl={vm.batLogo} name={vm.batName} short={vm.batShort} size={30} />
                      <span className="mc-team-name active" title={vm.batName}>{vm.batShort}</span>
                    </span>
                    <span className="mc-score live-num tabular" style={{ fontSize: '1.35rem' }}>{vm.score}</span>
                  </div>
                  <div className="mc-team-row">
                    <span className="mc-team-id">
                      <TeamLogo logoUrl={vm.bowlLogo} name={vm.bowlName} short={vm.bowlShort} size={30} />
                      <span className="mc-team-name" title={vm.bowlName}>{vm.bowlShort}</span>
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
                <div style={{ fontSize: '0.82rem', color: 'var(--cream)', fontWeight: 600 }}>{vm.status}</div>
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
                {/* Centered Chase / Status Banner */}
                {vm.status && (
                  <div className="crex-chase-banner" role="status">
                    {vm.status}
                  </div>
                )}

                {/* Horizontal Scrollable Past Overs + Current Over with 6+ Ball Holders */}
                <div className="crex-overs-timeline-bar">
                  <div
                    ref={oversScrollRef}
                    className="crex-overs-timeline-scroll"
                    aria-label="Past overs and current over ball-by-ball timeline. Scroll left for previous overs."
                  >
                    {vm.timelineOvers.length === 0 ? (
                      <div className="crex-over-group current">
                        <span className="crex-over-group-label tabular">{vm.overLabel}</span>
                        <OverHoldersStrip balls={[]} label={`${vm.overLabel} deliveries`} />
                        <span className="crex-over-group-sum tabular">= 0</span>
                      </div>
                    ) : (
                      vm.timelineOvers.map((ov) => (
                        <div
                          key={ov.over}
                          className={`crex-over-group ${ov.isCurrent ? 'current' : 'past'}`}
                        >
                          <span className="crex-over-group-label tabular">Over {ov.over}</span>
                          <OverHoldersStrip balls={ov.balls} label={`Over ${ov.over} deliveries`} />
                          <span className="crex-over-group-sum tabular">= {ov.runs}</span>
                        </div>
                      ))
                    )}
                  </div>
                  <button
                    type="button"
                    className="crex-overs-link-btn"
                    onClick={() => onChangeSubTab('graphs')}
                    aria-label="View overs breakdown and graphs"
                  >
                    <span>Overs</span>
                    <ChevronRight size={14} aria-hidden="true" />
                  </button>
                </div>

                <div className="crex-winprob">
                  <div className="crex-winprob-row-inline tabular">
                    <div className="crex-wp-team">
                      <span className="crex-wp-code">{vm.batShort}</span>
                      <span className="crex-wp-pct">{vm.winPctA}%</span>
                    </div>
                    <span className="crex-winprob-center" title={vm.hasInternetPrediction ? `Live internet prediction from ${vm.predictionSource}` : 'Estimated from live match state'}>
                      <Info size={13} aria-hidden="true" /> {vm.predictionSource}{vm.drawPct > 0 ? ` · Draw ${vm.drawPct}%` : ''}
                    </span>
                    <div className="crex-wp-team" style={{ alignItems: 'flex-end' }}>
                      <span className="crex-wp-code">{vm.bowlShort}</span>
                      <span className="crex-wp-pct">{vm.winPctB}%</span>
                    </div>
                  </div>
                  <div
                    className="crex-wp-track-inline"
                    role="img"
                    aria-label={`${vm.predictionSource}: ${vm.batShort} ${vm.winPctA}%, ${vm.bowlShort} ${vm.winPctB}%${vm.drawPct > 0 ? `, Draw ${vm.drawPct}%` : ''}`}
                  >
                    <div className="crex-wp-fill-a" style={{ width: `${vm.winPctA}%` }} />
                    <div className="crex-wp-fill-b" style={{ width: `${vm.winPctB}%` }} />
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
                      {vm.batters.length === 0 ? (
                        <tr>
                          <td colSpan={5} style={{ color: 'var(--text-muted)', fontSize: '0.82rem' }}>
                            Waiting for batter details.
                          </td>
                        </tr>
                      ) : (
                        vm.batters.map((b) => (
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
                        ))
                      )}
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
                      {vm.bowlers.length === 0 ? (
                        <tr>
                          <td colSpan={4} style={{ color: 'var(--text-muted)', fontSize: '0.82rem' }}>
                            Waiting for bowler details.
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
            )
          )}
        </section>

        {/* MATCH INFO TAB (FULL team names!) */}
        {subTab === 'info' && (
          <>
            <section className="panel" aria-label="Match information">
              <div className="panel-header">
                <h3 className="panel-title">
                  <Info size={16} color="var(--sky)" aria-hidden="true" />
                  Match info
                </h3>
                <span className="source-badge">{vm.info.format || vm.format || 'Match'}</span>
              </div>
              <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                {/* Full Team Names Banner */}
                <div className="xi-teams-grid">
                  <div className="info-kv" style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <TeamLogo logoUrl={vm.team1.logoUrl} name={vm.team1.name} short={vm.team1.short} size={36} />
                    <div>
                      <div className="info-k">Team 1</div>
                      <div className="info-v">{vm.team1.name}</div>
                    </div>
                  </div>
                  <div className="info-kv" style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <TeamLogo logoUrl={vm.team2.logoUrl} name={vm.team2.name} short={vm.team2.short} size={36} />
                    <div>
                      <div className="info-k">Team 2</div>
                      <div className="info-v">{vm.team2.name}</div>
                    </div>
                  </div>
                </div>

                {/* Key Match Details */}
                <div className="info-grid">
                  <div className="info-kv">
                    <span className="info-k">Series</span>
                    <span className="info-v">{vm.info.seriesName || vm.seriesName || 'Not listed'}</span>
                  </div>
                  <div className="info-kv">
                    <span className="info-k">Match</span>
                    <span className="info-v">{vm.info.matchLabel || vm.title}</span>
                  </div>
                  <div className="info-kv">
                    <span className="info-k" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <MapPin size={12} aria-hidden="true" /> Venue
                    </span>
                    <span className="info-v">
                      {[vm.info.venue || vm.venue, vm.info.city, vm.info.country].filter(Boolean).join(', ') || 'Venue not listed'}
                    </span>
                  </div>
                  <div className="info-kv">
                    <span className="info-k" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <Calendar size={12} aria-hidden="true" /> Date & time
                    </span>
                    <span className="info-v">{formatDateText(vm.info.dateText) || 'Live feed'}</span>
                  </div>
                  <div className="info-kv">
                    <span className="info-k">Toss</span>
                    <span className="info-v">{vm.info.toss || 'Toss details not published in live feed yet.'}</span>
                  </div>
                  <div className="info-kv">
                    <span className="info-k">Status</span>
                    <span className="info-v">{vm.status}</span>
                  </div>
                  <div className="info-kv">
                    <span className="info-k">Pitch condition</span>
                    <span className="info-v">{vm.info.pitchCondition || 'Pitch report not published in the live feed yet.'}</span>
                  </div>
                  <div className="info-kv">
                    <span className="info-k" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <Cloud size={12} aria-hidden="true" /> Weather
                    </span>
                    <span className="info-v">{vm.info.weather || 'Weather update not included in the live feed.'}</span>
                  </div>
                </div>

                {vm.info.umpires?.length > 0 && (
                  <div className="info-kv">
                    <span className="info-k">Match officials</span>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 2 }}>
                      {vm.info.umpires.map((u, idx) => (
                        <span key={`${u.name}-${idx}`} className="info-v" style={{ fontSize: '0.84rem' }}>
                          {u.name} <span style={{ color: 'var(--text-muted)', fontWeight: 500 }}>({u.role})</span>
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </section>

            {/* Playing XI */}
            <section className="panel" aria-label="Playing eleven">
              <div className="panel-header">
                <h3 className="panel-title">
                  <Users size={16} color="var(--sky)" aria-hidden="true" />
                  Playing XI
                </h3>
              </div>
              <div className="panel-body">
                {vm.info.playingXI?.length > 0 ? (
                  <div className="xi-teams-grid">
                    {vm.info.playingXI.map((team) => (
                      <div key={team.teamName} className="xi-team-card">
                        <div className="xi-team-head">
                          <TeamLogo logoUrl={team.logoUrl} name={team.teamName} short={team.teamShort} size={26} />
                          <span>{team.teamName}</span>
                        </div>
                        <div className="xi-player-list">
                          {team.players.map((p) => (
                            <div key={p.id} className="xi-player-row">
                              <span className="xi-player-name">
                                {p.name}
                                {p.isCaptain ? ' (c)' : ''}
                                {p.isKeeper ? ' (wk)' : ''}
                              </span>
                              {p.role && <span className="xi-player-role">{p.role}</span>}
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="state-box" style={{ padding: '18px 10px' }}>
                    <span>Playing XI is not published in the live feed yet for {vm.team1.name} vs {vm.team2.name}.</span>
                    {vm.cricinfoUrl && (
                      <a href={vm.cricinfoUrl} target="_blank" rel="noopener noreferrer" className="btn-secondary" style={{ textDecoration: 'none' }}>
                        View squads on ESPNcricinfo
                        <ExternalLink size={13} aria-hidden="true" />
                        <span className="sr-only">(opens in new tab)</span>
                      </a>
                    )}
                  </div>
                )}
              </div>
            </section>

            {/* Last 5 Matches Between These Teams */}
            <section className="panel" aria-label="Last 5 matches head to head">
              <div className="panel-header">
                <h3 className="panel-title">
                  <History size={16} color="var(--sky)" aria-hidden="true" />
                  Last 5 meetings
                </h3>
                <span className="source-badge">{vm.team1.short} vs {vm.team2.short}</span>
              </div>
              <div className="panel-body">
                {vm.info.headToHead?.length > 0 ? (
                  <div className="h2h-list">
                    {vm.info.headToHead.map((h) => (
                      <div key={h.id} className="h2h-row">
                        <span className="h2h-summary">{h.summary}</span>
                        {(h.date || h.venue) && (
                          <span className="h2h-meta">{[h.date, h.venue].filter(Boolean).join(', ')}</span>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="state-box" style={{ padding: '18px 10px' }}>
                    <span>Recent head-to-head stats for {vm.team1.name} vs {vm.team2.name} are not included in the live feed.</span>
                    {vm.cricinfoUrl && (
                      <a href={vm.cricinfoUrl} target="_blank" rel="noopener noreferrer" className="btn-secondary" style={{ textDecoration: 'none' }}>
                        Open match history
                        <ExternalLink size={13} aria-hidden="true" />
                        <span className="sr-only">(opens in new tab)</span>
                      </a>
                    )}
                  </div>
                )}
              </div>
            </section>
          </>
        )}

        {/* SCORECARD TAB — Reference layout: 2-tab switcher + clean full-width batting/extras/bowling */}
        {subTab === 'scorecard' && (() => {
          const inningsTabs = [...vm.scorecard];
          if (inningsTabs.length === 1) {
            const battedShort = String(inningsTabs[0].battingShort || '').toUpperCase();
            const otherTeam =
              battedShort === String(vm.team1.short || '').toUpperCase() ? vm.team2 : vm.team1;
            inningsTabs.push({
              inningsNumber: 2,
              battingTeam: otherTeam.name,
              battingShort: otherTeam.short,
              yetToBat: true,
              batters: [],
              bowlers: [],
              fallOfWickets: []
            });
          }

          return (
            <section className="sc-wrap" aria-label="Match scorecard">
              {inningsTabs.length === 0 ? (
                <div className="panel">
                  <div className="state-box">Scorecard details are not published yet.</div>
                </div>
              ) : (
                <>
                  <div
                    className={`sc-inn-grid ${inningsTabs.length > 2 ? 'multi' : ''}`}
                    role="tablist"
                    aria-label="Select innings"
                  >
                    {inningsTabs.map((inn, idx) => {
                      const isYet = Boolean(inn.yetToBat);
                      const isActive = !isYet && safeInnIdx === idx;
                      const shortLabel = String(inn.battingShort || inn.battingTeam || 'TM').toUpperCase();
                      return (
                        <button
                          key={`${inn.inningsNumber}-${shortLabel}`}
                          type="button"
                          role="tab"
                          aria-selected={isActive}
                          disabled={isYet}
                          className={`sc-inn-btn tabular ${isActive ? 'active' : ''} ${isYet ? 'yet' : ''}`}
                          onClick={() => !isYet && setSelectedInnIdx(idx)}
                        >
                          <span className="sc-inn-code">{shortLabel}</span>
                          {isYet ? (
                            <span className="sc-inn-sub">Yet to bat</span>
                          ) : (
                            <span className="sc-inn-score">
                              {inn.runs}-{inn.wickets}
                              {inn.overs ? ` (${inn.overs})` : ''}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {activeScorecardInn && (
                    <div className="sc-board">
                      <div className="crex-table-section">
                        <table className="sc-table" aria-label={`${activeScorecardInn.battingShort} batting scorecard`}>
                          <thead>
                            <tr>
                              <th scope="col">Batter &#8595;</th>
                              <th scope="col" className="num">R</th>
                              <th scope="col" className="num">B</th>
                              <th scope="col" className="num">4s</th>
                              <th scope="col" className="num">6s</th>
                              <th scope="col" className="num">SR</th>
                            </tr>
                          </thead>
                          <tbody>
                            {activeScorecardInn.batters?.length > 0 ? (
                              activeScorecardInn.batters.map((b) => {
                                const isNotOut = !b.dismissal;
                                return (
                                  <tr key={b.id || b.name}>
                                    <td className="sc-player-cell">
                                      <div className={`sc-player-name ${isNotOut ? 'not-out' : ''}`}>
                                        <span>{b.name}</span>
                                        {b.isStriker && (
                                          <span className="sc-bat-mark" title="On strike" aria-label="on strike">
                                            &#127951;
                                          </span>
                                        )}
                                      </div>
                                      <div className="sc-player-sub">
                                        {b.dismissal || (activeScorecardInn.isCurrent ? 'Batting' : 'Not out')}
                                      </div>
                                    </td>
                                    <td className="num tabular sc-runs">{b.runs}</td>
                                    <td className="num tabular">{b.balls}</td>
                                    <td className="num tabular">{b.fours}</td>
                                    <td className="num tabular">{b.sixes}</td>
                                    <td className="num tabular">{Number(b.strikeRate || 0).toFixed(2)}</td>
                                  </tr>
                                );
                              })
                            ) : (
                              <tr>
                                <td colSpan={6} className="sc-empty-cell">
                                  Detailed batter rows are not available in this feed snapshot.
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>

                      <div className="sc-extras-row tabular">
                        <div className="sc-extras-left">
                          <span className="sc-extras-label">Extras:</span>
                          <strong>{activeScorecardInn.extras ?? 0}</strong>
                        </div>
                        <div className="sc-total-right">
                          <span className="sc-extras-label">Total:</span>
                          <strong>
                            {activeScorecardInn.runs}-{activeScorecardInn.wickets}
                          </strong>
                          {activeScorecardInn.overs ? (
                            <span className="sc-overs-dim">({activeScorecardInn.overs} ov)</span>
                          ) : null}
                        </div>
                      </div>

                      {activeScorecardInn.fallOfWickets?.length > 0 && (
                        <div className="fow-strip">
                          <strong>Fall of wickets:</strong> {activeScorecardInn.fallOfWickets.join(', ')}
                        </div>
                      )}

                      <div className="crex-table-section">
                        <table className="sc-table" aria-label="Bowling figures">
                          <thead>
                            <tr>
                              <th scope="col">Bowler</th>
                              <th scope="col" className="num">O</th>
                              <th scope="col" className="num">M</th>
                              <th scope="col" className="num">R</th>
                              <th scope="col" className="num">W</th>
                              <th scope="col" className="num">Econ</th>
                            </tr>
                          </thead>
                          <tbody>
                            {activeScorecardInn.bowlers?.length > 0 ? (
                              activeScorecardInn.bowlers.map((bw) => (
                                <tr key={bw.id || bw.name}>
                                  <td className="sc-player-cell">
                                    <div className={`sc-player-name ${bw.isCurrent ? 'not-out' : ''}`}>
                                      {bw.name}
                                    </div>
                                  </td>
                                  <td className="num tabular">{bw.overs}</td>
                                  <td className="num tabular">{bw.maidens ?? 0}</td>
                                  <td className="num tabular">{bw.runs}</td>
                                  <td className="num tabular sc-runs">{bw.wickets}</td>
                                  <td className="num tabular">{Number(bw.economy || 0).toFixed(2)}</td>
                                </tr>
                              ))
                            ) : (
                              <tr>
                                <td colSpan={6} className="sc-empty-cell">
                                  Detailed bowling figures are not available in this feed snapshot.
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>

                      {vm.cricinfoUrl && (
                        <div className="sc-footer-link">
                          <a href={vm.cricinfoUrl} target="_blank" rel="noopener noreferrer">
                            Full scorecard on ESPNcricinfo
                            <ExternalLink size={12} aria-hidden="true" />
                            <span className="sr-only">(opens in new tab)</span>
                          </a>
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </section>
          );
        })()}

        {/* COMMENTARY TAB */}
        {subTab === 'commentary' && (
          <section className="panel" aria-label="Full ball-by-ball commentary">
            <div className="panel-header">
              <h3 className="panel-title">Commentary</h3>
              <span className="source-badge tabular">
                {vm.commentary.length} {vm.commentary.length === 1 ? 'ball' : 'balls'}
              </span>
            </div>
            {renderCommentaryList(680)}
          </section>
        )}

        {/* GRAPHS TAB */}
        {subTab === 'graphs' && (
          <>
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
                          style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', minWidth: 32, flex: 1 }}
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
                          <div style={{ width: '100%', maxWidth: 34, height: h, background: bg, borderRadius: '6px 6px 2px 2px' }} aria-hidden="true" />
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

            {/* Full Last 5 Overs Breakdown under Graphs / Overs */}
            {!vm.limitedDetails && (
              <section className="panel" aria-label="Last 5 overs breakdown">
                <div className="panel-header">
                  <h3 className="panel-title">
                    <History size={16} color="var(--sky)" aria-hidden="true" />
                    Last 5 overs
                  </h3>
                  <span className="source-badge tabular">
                    {vm.last5Overs.length} {vm.last5Overs.length === 1 ? 'over' : 'overs'}
                  </span>
                </div>
                <div className="panel-body">
                  {vm.last5Overs.length === 0 ? (
                    <div className="state-box">No overs recorded yet.</div>
                  ) : (
                    <div className="overs-history-list">
                      {vm.last5Overs.map((ov) => (
                        <div key={ov.over} className={`over-row-card ${ov.isCurrent ? 'current' : ''}`}>
                          <div className="over-row-meta">
                            <span className="over-row-num tabular">Over {ov.over}</span>
                            {ov.wickets > 0 && (
                              <span className="over-row-wkt tabular">
                                {ov.wickets} {ov.wickets === 1 ? 'wkt' : 'wkts'}
                              </span>
                            )}
                          </div>
                          <OverHoldersStrip balls={ov.balls} label={`Over ${ov.over} balls`} />
                          <span className="over-row-total tabular">{ov.runs} runs</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </section>
            )}
          </>
        )}

        {/* MATCH Q&A TAB */}
        {subTab === 'ask' && (
          <section className="panel" aria-label="Match Q&A">
            <div className="panel-header">
              <h3 className="panel-title">
                <MessageCircleQuestion size={16} color="var(--sky)" aria-hidden="true" /> Match Q&A
              </h3>
              <span className="source-badge">Live data only</span>
            </div>
            <div className="chips-row">
              {QUICK_QUESTIONS.map((q) => (
                <button key={q} type="button" className="chip" disabled={asking} onClick={() => submitQuestion(q)}>
                  {q}
                </button>
              ))}
            </div>
            <div className="messages-scroll" aria-live="polite">
              {qaList.length === 0 ? (
                <div className="state-box">Ask about the current score, batters, bowlers, run rate, or latest delivery.</div>
              ) : (
                qaList.map((it) => (
                  <React.Fragment key={it.id}>
                    <div className="ask-question">{it.question}</div>
                    <div className={`ask-answer ${it.refused ? 'refused' : ''}`}>
                      <div>{it.answer}</div>
                      {it.source === 'gemini' && (
                        <div style={{ marginTop: 4, fontSize: '0.68rem', color: 'var(--emerald)', fontWeight: 600 }}>
                          Gemini · Grounded in live match data
                        </div>
                      )}
                    </div>
                  </React.Fragment>
                ))
              )}
              {asking && (
                <div style={{ fontSize: '0.78rem', color: 'var(--sky)' }} role="status">
                  Checking live match data...
                </div>
              )}
            </div>
            {(askCooldown > 0 || askError) && (
              <div className="banner error" style={{ margin: '0 12px 8px' }} role="alert">
                <span>
                  {askCooldown > 0 ? `Too many questions at once. Wait ${askCooldown}s to ask again.` : askError}
                </span>
              </div>
            )}
            <form
              className="composer"
              onSubmit={(e) => {
                e.preventDefault();
                submitQuestion(question);
              }}
            >
              <input
                className="input"
                maxLength={400}
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder={askCooldown > 0 ? `Wait ${askCooldown}s to ask again` : 'Ask about this live match (5 / 10s)...'}
                aria-label="Ask a question about this match"
                disabled={asking || askCooldown > 0}
              />
              <button
                className="btn-primary"
                type="submit"
                disabled={asking || askCooldown > 0 || !question.trim()}
                aria-label="Send question"
              >
                <Send size={15} aria-hidden="true" />
              </button>
            </form>
          </section>
        )}
      </div>

      {/* RIGHT RAIL: Real Live Commentary (desktop on Live tab) */}
      {showRightRail && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <section className="panel" aria-label="Live commentary">
            <div className="panel-header">
              <h3 className="panel-title">Live commentary</h3>
              <button
                type="button"
                onClick={() => onChangeSubTab('commentary')}
                style={{
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--sky-bright)',
                  fontSize: '0.76rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 2
                }}
              >
                <span>All</span>
                <ChevronRight size={14} aria-hidden="true" />
              </button>
            </div>
            {renderCommentaryList(520)}
          </section>
        </div>
      )}
    </div>
  );
}
