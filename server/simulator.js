import { config } from './config.js';
import { computeScorecard, generateNextDelivery } from './cricket.js';

export function createSimulator({ db, wsHub, ai }) {
  let timer = null;
  let intervalMs = Math.max(200, Math.min(3000, config.simIntervalMs || 2500));
  let paused = false;
  let running = false;
  let inFlight = false;

  function scoreOverIfComplete(match, prevScorecard, nextScorecard) {
    const events = [];
    for (const innIdx of [0, 1]) {
      const nextInn = nextScorecard.innings[innIdx];
      const prevInn = prevScorecard.innings[innIdx];
      for (const ov of nextInn.overSummaries) {
        if (!ov.completed) continue;
        const wasCompleted = prevInn.overSummaries.some((p) => p.over === ov.over && p.completed);
        if (!wasCompleted) {
          const scored = db.scoreCompletedOverPredictions(match.id, match.cycle, nextInn.innings, ov.over, ov.runs);
          events.push({
            innings: nextInn.innings,
            over: ov.over,
            actualRuns: ov.runs,
            scoredCount: scored.length,
            scored
          });
        }
      }
    }
    return events;
  }

  function triggerInningsSummaryAsync(matchId, cycle, inningsData) {
    ai.generateInningsSummary(inningsData)
      .then((summaryObj) => {
        const saved = db.saveInningsSummary({
          matchId,
          cycle,
          innings: inningsData.innings,
          team: inningsData.battingTeam,
          scoreLine: summaryObj.scoreLine,
          highlights: summaryObj.highlights,
          summary: summaryObj.summary,
          source: summaryObj.source
        });
        wsHub.broadcast(matchId, {
          type: 'innings_summary',
          matchId,
          cycle,
          innings: inningsData.innings,
          data: saved
        });
      })
      .catch((err) => {
        console.error('[simulator] Innings summary error:', err.message);
      });
  }

  function triggerCommentaryAsync(matchId, ball) {
    ai.generateBallCommentary(ball)
      .then(({ commentary, source }) => {
        db.updateBallCommentary(matchId, ball.seq, commentary, source);
        wsHub.broadcast(matchId, {
          type: 'commentary',
          matchId,
          seq: ball.seq,
          commentary,
          source
        });
      })
      .catch((err) => {
        console.error('[simulator] Commentary error:', err.message);
      });
  }

  function advanceBall(matchId = 'demo', forcedEvent = null, { autoLoop = true } = {}) {
    let match = db.getMatch(matchId);
    if (!match) return null;

    let cycleBalls = db.getCycleBalls(matchId, match.cycle);
    let prevScorecard = computeScorecard(match, cycleBalls);

    // If match finished and autoLoop is true (for always-live demo match), start a fresh cycle
    // while keeping seq strictly increasing forever!
    if (prevScorecard.phase === 'completed') {
      if (!autoLoop) return { completed: true, scorecard: prevScorecard, ball: null };
      match = db.updateMatchCycle(matchId, Number(match.cycle || 1) + 1, 'live');
      cycleBalls = [];
      prevScorecard = computeScorecard(match, cycleBalls);
      wsHub.broadcast(matchId, {
        type: 'cycle_reset',
        matchId,
        cycle: match.cycle,
        lastSeq: db.getLastSeq(matchId),
        scorecard: prevScorecard
      });
    }

    const nextSeq = db.getNextSeq(matchId);
    const rawBall = generateNextDelivery(match, cycleBalls, nextSeq, forcedEvent);
    if (!rawBall) return null;

    // 1. Persist ball synchronously (zero data loss)
    const savedBall = db.insertBall(rawBall);

    // 2. Recompute scorecard with the new ball
    const updatedBalls = [...cycleBalls, rawBall];
    const nextScorecard = computeScorecard(match, updatedBalls);

    // If match completed on this ball, update match status (demo loops on next tick!)
    if (nextScorecard.phase === 'completed' && matchId !== 'demo') {
      db.updateMatchStatus(matchId, 'completed');
    }

    // 3. Broadcast ball IMMEDIATELY (AI commentary runs async and never blocks!)
    wsHub.broadcast(matchId, {
      type: 'ball',
      ...savedBall,
      emittedAt: Date.now(),
      scorecard: {
        phase: nextScorecard.phase,
        cycle: nextScorecard.cycle,
        currentInnings: nextScorecard.currentInnings,
        currentOver: nextScorecard.currentOver,
        target: nextScorecard.target,
        requiredRuns: nextScorecard.requiredRuns,
        remainingBalls: nextScorecard.remainingBalls,
        requiredRunRate: nextScorecard.requiredRunRate,
        resultText: nextScorecard.resultText,
        nextPredictableOver: nextScorecard.nextPredictableOver,
        activeInnings: nextScorecard.activeInnings
      }
    });

    // 4. Score completed over predictions & push leaderboard live
    const completedEvents = scoreOverIfComplete(match, prevScorecard, nextScorecard);
    if (completedEvents.length > 0) {
      const leaderboard = db.getLeaderboard(matchId);
      for (const ev of completedEvents) {
        wsHub.broadcast(matchId, {
          type: 'prediction_scored',
          matchId,
          cycle: match.cycle,
          ...ev
        });
      }
      wsHub.broadcast(matchId, {
        type: 'leaderboard',
        matchId,
        leaderboard
      });
    }

    // 5. Async AI commentary (never blocks step 3!)
    triggerCommentaryAsync(matchId, savedBall);

    // 6. Async AI innings summary (G2) when an innings ends
    for (const idx of [0, 1]) {
      const justEnded = !prevScorecard.innings[idx].completed && nextScorecard.innings[idx].completed;
      if (justEnded) {
        triggerInningsSummaryAsync(matchId, match.cycle, nextScorecard.innings[idx]);
      }
    }

    return { ball: savedBall, scorecard: nextScorecard, scoredOvers: completedEvents };
  }

  function tick() {
    if (paused || inFlight) return;
    inFlight = true;
    try {
      advanceBall('demo', null, { autoLoop: true });
    } catch (err) {
      console.error('[simulator] Tick error:', err.message);
    } finally {
      inFlight = false;
    }
  }

  return {
    start() {
      if (running) return;
      running = true;
      paused = false;
      timer = setInterval(tick, intervalMs);
      timer.unref?.();
      console.log(`[simulator] Live demo ball simulator started (every ${intervalMs}ms)`);
    },

    stop() {
      if (timer) clearInterval(timer);
      timer = null;
      running = false;
    },

    pause() {
      paused = true;
      return this.getStatus();
    },

    resume() {
      paused = false;
      return this.getStatus();
    },

    setIntervalMs(ms) {
      const next = Math.max(250, Math.min(3000, Number(ms) || 2500));
      intervalMs = next;
      if (running) {
        clearInterval(timer);
        timer = setInterval(tick, intervalMs);
        timer.unref?.();
      }
      return this.getStatus();
    },

    resetMatch(matchId = 'demo') {
      const match = db.getMatch(matchId);
      if (!match) return null;
      const updated = db.updateMatchCycle(matchId, Number(match.cycle || 1) + 1, 'live');
      const scorecard = computeScorecard(updated, []);
      wsHub.broadcast(matchId, {
        type: 'cycle_reset',
        matchId,
        cycle: updated.cycle,
        lastSeq: db.getLastSeq(matchId),
        scorecard
      });
      return scorecard;
    },

    advanceBall,

    getStatus() {
      return { running, paused, intervalMs };
    }
  };
}
