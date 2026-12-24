export const PREDICTION_BUCKETS = ['0-5', '6-10', '11+'];

export const DEFAULT_ROSTERS = {
  india: {
    name: 'India XI',
    short: 'IND',
    players: [
      { name: 'Rohit Sharma', role: 'bat', isBowler: false },
      { name: 'Yashasvi Jaiswal', role: 'bat', isBowler: false },
      { name: 'Virat Kohli', role: 'bat', isBowler: false },
      { name: 'Suryakumar Yadav', role: 'bat', isBowler: false },
      { name: 'Rishabh Pant', role: 'wk', isBowler: false },
      { name: 'Hardik Pandya', role: 'ar', isBowler: true },
      { name: 'Ravindra Jadeja', role: 'ar', isBowler: true },
      { name: 'Axar Patel', role: 'ar', isBowler: true },
      { name: 'Kuldeep Yadav', role: 'bowl', isBowler: true },
      { name: 'Jasprit Bumrah', role: 'bowl', isBowler: true },
      { name: 'Arshdeep Singh', role: 'bowl', isBowler: true }
    ]
  },
  australia: {
    name: 'Australia XI',
    short: 'AUS',
    players: [
      { name: 'Travis Head', role: 'bat', isBowler: false },
      { name: 'Mitchell Marsh', role: 'ar', isBowler: true },
      { name: 'Steve Smith', role: 'bat', isBowler: false },
      { name: 'Glenn Maxwell', role: 'ar', isBowler: true },
      { name: 'Marcus Stoinis', role: 'ar', isBowler: true },
      { name: 'Josh Inglis', role: 'wk', isBowler: false },
      { name: 'Tim David', role: 'bat', isBowler: false },
      { name: 'Pat Cummins', role: 'bowl', isBowler: true },
      { name: 'Mitchell Starc', role: 'bowl', isBowler: true },
      { name: 'Adam Zampa', role: 'bowl', isBowler: true },
      { name: 'Josh Hazlewood', role: 'bowl', isBowler: true }
    ]
  },
  bengaluru: {
    name: 'Bengaluru Blitz',
    short: 'BLR',
    players: [
      { name: 'Phil Salt', role: 'wk', isBowler: false },
      { name: 'Devdutt Padikkal', role: 'bat', isBowler: false },
      { name: 'Rajat Patidar', role: 'bat', isBowler: false },
      { name: 'Liam Livingstone', role: 'ar', isBowler: true },
      { name: 'Jitesh Sharma', role: 'wk', isBowler: false },
      { name: 'Krunal Pandya', role: 'ar', isBowler: true },
      { name: 'Tim David', role: 'bat', isBowler: false },
      { name: 'Bhuvneshwar Kumar', role: 'bowl', isBowler: true },
      { name: 'Josh Hazlewood', role: 'bowl', isBowler: true },
      { name: 'Yash Dayal', role: 'bowl', isBowler: true },
      { name: 'Suyash Sharma', role: 'bowl', isBowler: true }
    ]
  },
  chennai: {
    name: 'Chennai Kings',
    short: 'CHE',
    players: [
      { name: 'Ruturaj Gaikwad', role: 'bat', isBowler: false },
      { name: 'Devon Conway', role: 'wk', isBowler: false },
      { name: 'Rachin Ravindra', role: 'ar', isBowler: true },
      { name: 'Shivam Dube', role: 'ar', isBowler: false },
      { name: 'Ravindra Jadeja', role: 'ar', isBowler: true },
      { name: 'MS Dhoni', role: 'wk', isBowler: false },
      { name: 'Sam Curran', role: 'ar', isBowler: true },
      { name: 'R Ashwin', role: 'bowl', isBowler: true },
      { name: 'Khaleel Ahmed', role: 'bowl', isBowler: true },
      { name: 'Matheesha Pathirana', role: 'bowl', isBowler: true },
      { name: 'Noor Ahmad', role: 'bowl', isBowler: true }
    ]
  }
};

export function formatOvers(legalBalls) {
  const safe = Math.max(0, Number(legalBalls) || 0);
  const completed = Math.floor(safe / 6);
  const rem = safe % 6;
  return `${completed}.${rem}`;
}

export function calculateRunRate(runs, legalBalls) {
  if (!legalBalls || legalBalls <= 0) return 0;
  return Number(((runs * 6) / legalBalls).toFixed(2));
}

export function getBucketForRuns(runs) {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

export function isValidBucket(bucket) {
  return PREDICTION_BUCKETS.includes(bucket);
}

export function scorePrediction(predictedBucket, actualRuns) {
  const actualBucket = getBucketForRuns(actualRuns);
  const predIdx = PREDICTION_BUCKETS.indexOf(predictedBucket);
  const actualIdx = PREDICTION_BUCKETS.indexOf(actualBucket);
  if (predIdx === -1 || actualIdx === -1) {
    return { points: 0, actualBucket, actualRuns };
  }
  const diff = Math.abs(predIdx - actualIdx);
  const points = diff === 0 ? 10 : diff === 1 ? 3 : 0;
  return { points, actualBucket, actualRuns };
}

function getTeamByCode(match, code) {
  const rosterA = Array.isArray(match.teamARoster) ? match.teamARoster : JSON.parse(match.team_a_roster || '[]');
  const rosterB = Array.isArray(match.teamBRoster) ? match.teamBRoster : JSON.parse(match.team_b_roster || '[]');
  const teamAShort = match.teamAShort || match.team_a_short;
  const teamA = match.teamA || match.team_a;
  const teamBShort = match.teamBShort || match.team_b_short;
  const teamB = match.teamB || match.team_b;

  if (code === teamAShort || code === teamA) {
    return { name: teamA, short: teamAShort, roster: rosterA };
  }
  return { name: teamB, short: teamBShort, roster: rosterB };
}

function getInningsTeams(match, inningsNum) {
  const firstCode = match.battingFirst || match.batting_first || match.teamAShort || match.team_a_short;
  const secondCode = match.battingSecond || match.batting_second || match.teamBShort || match.team_b_short;
  const batCode = inningsNum === 1 ? firstCode : secondCode;
  const bowlCode = inningsNum === 1 ? secondCode : firstCode;
  return {
    batting: getTeamByCode(match, batCode),
    bowling: getTeamByCode(match, bowlCode)
  };
}

function createEmptyInningsState(match, inningsNum) {
  const { batting, bowling } = getInningsTeams(match, inningsNum);
  const bowlers = bowling.roster.filter((p) => p.isBowler).map((p) => p.name);
  const bowlerPool = bowlers.length >= 2 ? bowlers : bowling.roster.slice(-5).map((p) => p.name);
  return {
    innings: inningsNum,
    battingTeam: batting.name,
    battingShort: batting.short,
    bowlingTeam: bowling.name,
    bowlingShort: bowling.short,
    battingRoster: batting.roster.map((p) => p.name),
    bowlingRoster: bowlerPool,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    overs: '0.0',
    runRate: 0,
    fours: 0,
    sixes: 0,
    dots: 0,
    extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0, total: 0 },
    batsmenMap: new Map(),
    bowlersMap: new Map(),
    fallOfWickets: [],
    overMap: new Map(),
    completed: false,
    striker: batting.roster[0]?.name || 'Batter 1',
    nonStriker: batting.roster[1]?.name || 'Batter 2',
    nextBatterIdx: 2,
    currentBowler: bowlerPool[0] || 'Bowler 1',
    lastOverBowler: null,
    lastBowlerIdx: 0,
    dismissed: new Set(),
    lastPartnershipRuns: 0,
    lastPartnershipBalls: 0
  };
}

function ensureBatter(inn, name) {
  if (!inn.batsmenMap.has(name)) {
    inn.batsmenMap.set(name, {
      name,
      runs: 0,
      balls: 0,
      fours: 0,
      sixes: 0,
      strikeRate: 0,
      out: false,
      dismissal: 'not out',
      order: inn.batsmenMap.size
    });
  }
  return inn.batsmenMap.get(name);
}

function ensureBowler(inn, name) {
  if (!inn.bowlersMap.has(name)) {
    inn.bowlersMap.set(name, {
      name,
      legalBalls: 0,
      overs: '0.0',
      runs: 0,
      wickets: 0,
      wides: 0,
      noBalls: 0,
      dots: 0,
      maidens: 0,
      economy: 0,
      order: inn.bowlersMap.size
    });
  }
  return inn.bowlersMap.get(name);
}

function finalizeInnings(inn, oversLimit, target) {
  const batsmen = Array.from(inn.batsmenMap.values())
    .sort((a, b) => a.order - b.order)
    .map((b) => ({
      ...b,
      strikeRate: b.balls > 0 ? Number(((b.runs * 100) / b.balls).toFixed(1)) : 0,
      onCrease: !b.out && (b.name === inn.striker || b.name === inn.nonStriker),
      isStriker: !b.out && b.name === inn.striker
    }));

  const overSummaries = Array.from(inn.overMap.values())
    .sort((a, b) => a.over - b.over)
    .map((ov) => ({
      ...ov,
      bucket: ov.completed ? getBucketForRuns(ov.runs) : null
    }));

  // Compute maidens
  const maidenCounts = new Map();
  for (const ov of overSummaries) {
    if (ov.completed && ov.runs === 0 && ov.bowler) {
      maidenCounts.set(ov.bowler, (maidenCounts.get(ov.bowler) || 0) + 1);
    }
  }

  const bowlers = Array.from(inn.bowlersMap.values())
    .sort((a, b) => a.order - b.order)
    .map((bw) => ({
      ...bw,
      overs: formatOvers(bw.legalBalls),
      maidens: maidenCounts.get(bw.name) || 0,
      economy: bw.legalBalls > 0 ? Number(((bw.runs * 6) / bw.legalBalls).toFixed(2)) : 0
    }));

  const completedOvers = Math.floor(inn.legalBalls / 6);
  const currentOverNumber = inn.completed ? completedOvers : completedOvers + 1;
  const activeOverObj = inn.overMap.get(currentOverNumber) || null;
  const allOut = inn.wickets >= Math.max(1, inn.battingRoster.length - 1);
  const oversDone = inn.legalBalls >= oversLimit * 6;
  const targetChased = target !== null && inn.runs >= target;

  inn.completed = allOut || oversDone || targetChased;
  inn.overs = formatOvers(inn.legalBalls);
  inn.runRate = calculateRunRate(inn.runs, inn.legalBalls);

  return {
    innings: inn.innings,
    battingTeam: inn.battingTeam,
    battingShort: inn.battingShort,
    bowlingTeam: inn.bowlingTeam,
    bowlingShort: inn.bowlingShort,
    runs: inn.runs,
    wickets: inn.wickets,
    legalBalls: inn.legalBalls,
    overs: inn.overs,
    runRate: inn.runRate,
    fours: inn.fours,
    sixes: inn.sixes,
    dots: inn.dots,
    extras: inn.extras,
    completed: inn.completed,
    batsmen,
    bowlers,
    fallOfWickets: inn.fallOfWickets,
    overSummaries,
    currentPartnership: {
      runs: inn.lastPartnershipRuns,
      balls: inn.lastPartnershipBalls,
      batters: [inn.striker, inn.nonStriker].filter(Boolean)
    },
    currentBowler: inn.currentBowler,
    striker: inn.striker,
    nonStriker: inn.nonStriker,
    lastOverBowler: inn.lastOverBowler,
    currentOverNumber: inn.completed ? completedOvers : currentOverNumber,
    currentOverBalls: activeOverObj ? activeOverObj.balls : [],
    nextBatterIdx: inn.nextBatterIdx,
    lastBowlerIdx: inn.lastBowlerIdx,
    battingRoster: inn.battingRoster,
    bowlingRoster: inn.bowlingRoster,
    dismissed: Array.from(inn.dismissed)
  };
}

export function normalizeBall(row) {
  if (!row) return null;
  return {
    seq: Number(row.seq),
    matchId: row.match_id ?? row.matchId,
    cycle: Number(row.cycle ?? 1),
    innings: Number(row.innings),
    over: Number(row.over_num ?? row.over),
    ballInOver: Number(row.ball_in_over ?? row.ballInOver),
    legalBallNum: Number(row.legal_ball_num ?? row.legalBallNum),
    isLegal: Boolean(row.is_legal ?? row.isLegal),
    batter: row.batter,
    nonStriker: row.non_striker ?? row.nonStriker,
    bowler: row.bowler,
    runsBatter: Number(row.runs_batter ?? row.runsBatter ?? 0),
    runsExtras: Number(row.runs_extras ?? row.runsExtras ?? 0),
    runsTotal: Number(row.runs_total ?? row.runsTotal ?? 0),
    extraType: row.extra_type ?? row.extraType ?? null,
    isWicket: Boolean(row.is_wicket ?? row.isWicket),
    wicketType: row.wicket_type ?? row.wicketType ?? null,
    dismissedBatter: row.dismissed_batter ?? row.dismissedBatter ?? null,
    fielder: row.fielder ?? null,
    scoreRuns: Number(row.score_runs ?? row.scoreRuns ?? 0),
    scoreWickets: Number(row.score_wickets ?? row.scoreWickets ?? 0),
    oversDisplay: row.overs_display ?? row.oversDisplay ?? '0.0',
    runRate: Number(row.run_rate ?? row.runRate ?? 0),
    description: row.description ?? '',
    commentary: row.commentary ?? null,
    commentarySource: row.commentary_source ?? row.commentarySource ?? null,
    timestamp: row.created_at ?? row.timestamp ?? new Date().toISOString()
  };
}

export function computeScorecard(match, rawBalls = []) {
  const oversLimit = Number(match.oversLimit || match.overs_limit || 10);
  const balls = rawBalls.map(normalizeBall).sort((a, b) => a.seq - b.seq);

  const inn1 = createEmptyInningsState(match, 1);
  const inn2 = createEmptyInningsState(match, 2);

  ensureBatter(inn1, inn1.striker);
  ensureBatter(inn1, inn1.nonStriker);

  let inn2Initialized = false;

  for (const ball of balls) {
    const inn = ball.innings === 2 ? inn2 : inn1;
    if (ball.innings === 2 && !inn2Initialized) {
      ensureBatter(inn2, inn2.striker);
      ensureBatter(inn2, inn2.nonStriker);
      inn2Initialized = true;
    }

    const batter = ensureBatter(inn, ball.batter);
    ensureBatter(inn, ball.nonStriker || inn.nonStriker);
    const bowler = ensureBowler(inn, ball.bowler);

    inn.striker = ball.batter;
    inn.nonStriker = ball.nonStriker || inn.nonStriker;
    inn.currentBowler = ball.bowler;

    // Update totals
    inn.runs += ball.runsTotal;
    if (ball.extraType === 'wide') {
      inn.extras.wides += ball.runsExtras;
      inn.extras.total += ball.runsExtras;
      bowler.wides += 1;
      bowler.runs += ball.runsExtras;
    } else if (ball.extraType === 'noball') {
      inn.extras.noBalls += ball.runsExtras;
      inn.extras.total += ball.runsExtras;
      bowler.noBalls += 1;
      bowler.runs += ball.runsTotal;
    } else if (ball.extraType === 'bye') {
      inn.extras.byes += ball.runsExtras;
      inn.extras.total += ball.runsExtras;
    } else if (ball.extraType === 'legbye') {
      inn.extras.legByes += ball.runsExtras;
      inn.extras.total += ball.runsExtras;
    } else {
      bowler.runs += ball.runsTotal;
    }

    // Batter stats
    if (ball.extraType !== 'wide') {
      batter.balls += 1;
      inn.lastPartnershipBalls += 1;
    }
    batter.runs += ball.runsBatter;
    if (ball.runsBatter === 4) {
      batter.fours += 1;
      inn.fours += 1;
    }
    if (ball.runsBatter === 6) {
      batter.sixes += 1;
      inn.sixes += 1;
    }

    // Legal ball tracking
    if (ball.isLegal) {
      inn.legalBalls += 1;
      bowler.legalBalls += 1;
      if (ball.runsTotal === 0) {
        inn.dots += 1;
        bowler.dots += 1;
      }
    }

    inn.lastPartnershipRuns += ball.runsTotal;

    // Over summary
    const ovNum = ball.over;
    if (!inn.overMap.has(ovNum)) {
      inn.overMap.set(ovNum, {
        over: ovNum,
        innings: ball.innings,
        bowler: ball.bowler,
        runs: 0,
        wickets: 0,
        legalBalls: 0,
        completed: false,
        balls: []
      });
    }
    const ov = inn.overMap.get(ovNum);
    ov.runs += ball.runsTotal;
    ov.bowler = ball.bowler;
    if (ball.isLegal) ov.legalBalls += 1;
    if (ball.isWicket) ov.wickets += 1;
    const badge = ball.isWicket
      ? 'W'
      : ball.extraType === 'wide'
      ? (ball.runsTotal > 1 ? `${ball.runsTotal}wd` : 'WD')
      : ball.extraType === 'noball'
      ? (ball.runsBatter > 0 ? `${ball.runsTotal}nb` : 'NB')
      : String(ball.runsTotal);
    ov.balls.push({
      seq: ball.seq,
      label: badge,
      runsTotal: ball.runsTotal,
      runsBatter: ball.runsBatter,
      isWicket: ball.isWicket,
      isLegal: ball.isLegal,
      extraType: ball.extraType
    });

    // Wicket handling
    if (ball.isWicket) {
      inn.wickets += 1;
      if (ball.wicketType !== 'run out') {
        bowler.wickets += 1;
      }
      const victimName = ball.dismissedBatter || ball.batter;
      const victim = ensureBatter(inn, victimName);
      victim.out = true;
      victim.dismissal = formatDismissal(ball);
      inn.dismissed.add(victimName);

      inn.fallOfWickets.push({
        wicketNumber: inn.wickets,
        score: inn.runs,
        overs: formatOvers(inn.legalBalls),
        batter: victimName,
        bowler: ball.bowler,
        dismissal: victim.dismissal
      });

      inn.lastPartnershipRuns = 0;
      inn.lastPartnershipBalls = 0;

      // Bring in next batter
      const incoming = inn.battingRoster[inn.nextBatterIdx];
      if (incoming) {
        inn.nextBatterIdx += 1;
        ensureBatter(inn, incoming);
        if (victimName === inn.striker) {
          inn.striker = incoming;
        } else {
          inn.nonStriker = incoming;
        }
      }
    }

    // Strike rotation on odd runs (runs scored off bat or running extras)
    const runSwapBasis = ball.extraType === 'wide' ? ball.runsExtras - 1 : ball.extraType === 'noball' ? ball.runsBatter : ball.runsTotal;
    if (runSwapBasis % 2 === 1) {
      const tmp = inn.striker;
      inn.striker = inn.nonStriker;
      inn.nonStriker = tmp;
    }

    // End of over completion
    if (ball.isLegal && ov.legalBalls >= 6) {
      ov.completed = true;
      inn.lastOverBowler = ball.bowler;
      // Rotate strike at end of over
      const tmp = inn.striker;
      inn.striker = inn.nonStriker;
      inn.nonStriker = tmp;
      // Pick next bowler
      const nextIdx = (inn.bowlingRoster.indexOf(ball.bowler) + 1) % inn.bowlingRoster.length;
      inn.lastBowlerIdx = nextIdx;
      inn.currentBowler = inn.bowlingRoster[nextIdx];
    }
  }

  const innings1 = finalizeInnings(inn1, oversLimit, null);
  const target = innings1.completed ? innings1.runs + 1 : null;

  if (inn2Initialized) {
    // Already ensured batters
  }
  const innings2 = finalizeInnings(inn2, oversLimit, target);

  let currentInnings = 1;
  let phase = 'live';
  let resultText = null;

  if (innings1.completed && !innings2.completed) {
    currentInnings = 2;
    phase = 'live';
  } else if (innings1.completed && innings2.completed) {
    currentInnings = 2;
    phase = 'completed';
    if (innings2.runs >= target) {
      const wktsLeft = Math.max(1, innings2.battingRoster.length - 1 - innings2.wickets);
      resultText = `${innings2.battingTeam} won by ${wktsLeft} wicket${wktsLeft === 1 ? '' : 's'}`;
    } else if (innings2.runs === innings1.runs) {
      resultText = 'Match tied!';
    } else {
      const margin = innings1.runs - innings2.runs;
      resultText = `${innings1.battingTeam} won by ${margin} run${margin === 1 ? '' : 's'}`;
    }
  }

  const active = currentInnings === 2 ? innings2 : innings1;
  const maxBalls = oversLimit * 6;
  const remainingBalls = currentInnings === 2 ? Math.max(0, maxBalls - innings2.legalBalls) : Math.max(0, maxBalls - innings1.legalBalls);
  const requiredRuns = currentInnings === 2 && target !== null ? Math.max(0, target - innings2.runs) : null;
  const requiredRunRate =
    currentInnings === 2 && target !== null && remainingBalls > 0
      ? Number(((requiredRuns * 6) / remainingBalls).toFixed(2))
      : null;

  // Next over that is NOT started yet (0 balls bowled in that over)
  const completedOversInActive = active.overSummaries.filter((o) => o.completed).length;
  const openOver = active.currentOverNumber;
  const hasBallInOpenOver = active.overSummaries.some((o) => o.over === openOver && o.balls.length > 0);
  let nextPredictableOver = null;
  if (phase !== 'completed') {
    if (!hasBallInOpenOver && openOver <= oversLimit) {
      nextPredictableOver = { innings: currentInnings, over: openOver };
    } else if (openOver + 1 <= oversLimit) {
      nextPredictableOver = { innings: currentInnings, over: openOver + 1 };
    } else if (currentInnings === 1) {
      nextPredictableOver = { innings: 2, over: 1 };
    }
  }

  const lastBall = balls.length > 0 ? balls[balls.length - 1] : null;
  const lastSeq = lastBall ? lastBall.seq : 0;

  return {
    matchId: match.id,
    title: match.title,
    venue: match.venue,
    format: match.format,
    oversLimit,
    cycle: Number(match.cycle || 1),
    phase,
    status: phase === 'completed' ? 'completed' : match.status || 'live',
    resultText,
    lastSeq,
    totalBalls: balls.length,
    currentInnings,
    currentOver: active.currentOverNumber,
    completedOvers: completedOversInActive,
    target,
    requiredRuns,
    remainingBalls,
    requiredRunRate,
    nextPredictableOver,
    activeInnings: {
      innings: active.innings,
      battingTeam: active.battingTeam,
      battingShort: active.battingShort,
      bowlingTeam: active.bowlingTeam,
      bowlingShort: active.bowlingShort,
      runs: active.runs,
      wickets: active.wickets,
      legalBalls: active.legalBalls,
      overs: active.overs,
      runRate: active.runRate,
      fours: active.fours,
      sixes: active.sixes,
      dots: active.dots,
      extras: active.extras,
      striker: active.batsmen.find((b) => b.name === active.striker) || null,
      nonStriker: active.batsmen.find((b) => b.name === active.nonStriker) || null,
      currentBowler: active.bowlers.find((b) => b.name === active.currentBowler) || {
        name: active.currentBowler,
        overs: '0.0',
        runs: 0,
        wickets: 0,
        economy: 0
      },
      currentOverBalls: active.currentOverBalls,
      currentPartnership: active.currentPartnership
    },
    innings: [innings1, innings2],
    lastBall
  };
}

export function isOverLocked(scorecard, ballsInCycle, inningsNum, overNum) {
  if (scorecard.phase === 'completed') return true;
  if (inningsNum < scorecard.currentInnings) return true;
  if (inningsNum > 2 || overNum < 1 || overNum > scorecard.oversLimit) return true;
  const started = ballsInCycle.some((b) => Number(b.innings) === inningsNum && Number(b.over_num ?? b.over) === overNum);
  return started;
}

export function formatDismissal(ball) {
  const type = ball.wicketType || 'out';
  const bowler = ball.bowler;
  const fielder = ball.fielder;
  switch (type) {
    case 'caught':
      return fielder && fielder !== bowler ? `c ${fielder} b ${bowler}` : `c & b ${bowler}`;
    case 'bowled':
      return `b ${bowler}`;
    case 'lbw':
      return `lbw b ${bowler}`;
    case 'stumped':
      return `st ${fielder || 'wk'} b ${bowler}`;
    case 'run out':
      return `run out (${fielder || 'direct hit'})`;
    default:
      return `${type} b ${bowler}`;
  }
}

function buildBallDescription(event) {
  const { bowler, batter, runsBatter, extraType, isWicket, wicketType, fielder } = event;
  if (isWicket) {
    if (wicketType === 'bowled') return `${bowler} to ${batter}, OUT! Timber! Clean bowled!`;
    if (wicketType === 'caught') return `${bowler} to ${batter}, OUT! Caught by ${fielder || bowler}!`;
    if (wicketType === 'lbw') return `${bowler} to ${batter}, OUT! Trapped LBW in front!`;
    if (wicketType === 'stumped') return `${bowler} to ${batter}, OUT! Stumped by ${fielder || 'the keeper'}!`;
    return `${bowler} to ${batter}, OUT! Run out (${fielder || 'sharp fielding'})!`;
  }
  if (extraType === 'wide') {
    return `${bowler} to ${batter}, WIDE ball! ${event.runsTotal} extra${event.runsTotal > 1 ? 's' : ''}.`;
  }
  if (extraType === 'noball') {
    return runsBatter > 0
      ? `${bowler} to ${batter}, NO BALL! Free hit coming up, ${runsBatter} run${runsBatter > 1 ? 's' : ''} off the bat.`
      : `${bowler} to ${batter}, NO BALL! Overstepped by the bowler.`;
  }
  if (runsBatter === 6) return `${bowler} to ${batter}, SIX! Launched high over the ropes!`;
  if (runsBatter === 4) return `${bowler} to ${batter}, FOUR! Pierces the gap brilliantly!`;
  if (runsBatter === 0) return `${bowler} to ${batter}, no run. Good disciplined delivery.`;
  if (runsBatter === 1) return `${bowler} to ${batter}, 1 run. Rotates the strike nicely.`;
  if (runsBatter === 2) return `${bowler} to ${batter}, 2 runs. Quick running between the wickets.`;
  return `${bowler} to ${batter}, ${runsBatter} runs.`;
}

function pickWeightedEvent(rng = Math.random) {
  const r = rng();
  if (r < 0.25) return 'dot';
  if (r < 0.56) return '1';
  if (r < 0.69) return '2';
  if (r < 0.71) return '3';
  if (r < 0.84) return '4';
  if (r < 0.91) return '6';
  if (r < 0.955) return 'wicket';
  if (r < 0.985) return 'wide';
  return 'noball';
}

export function generateNextDelivery(match, cycleBalls, nextSeq, forcedEvent = null, rng = Math.random) {
  const scorecard = computeScorecard(match, cycleBalls);
  if (scorecard.phase === 'completed') {
    return null;
  }

  const innNum = scorecard.currentInnings;
  const inn = scorecard.innings[innNum - 1];
  const overNum = inn.currentOverNumber;
  const legalInThisOver = inn.currentOverBalls.filter((b) => b.isLegal).length;

  const batter = inn.striker;
  const nonStriker = inn.nonStriker;
  const bowler = inn.currentBowler;

  const eventKey = forcedEvent || pickWeightedEvent(rng);
  let runsBatter = 0;
  let runsExtras = 0;
  let extraType = null;
  let isLegal = true;
  let isWicket = false;
  let wicketType = null;
  let dismissedBatter = null;
  let fielder = null;

  switch (eventKey) {
    case 'dot':
    case '0':
      runsBatter = 0;
      break;
    case '1':
      runsBatter = 1;
      break;
    case '2':
      runsBatter = 2;
      break;
    case '3':
      runsBatter = 3;
      break;
    case '4':
      runsBatter = 4;
      break;
    case '6':
      runsBatter = 6;
      break;
    case 'wide':
      extraType = 'wide';
      runsExtras = rng() < 0.1 ? 2 : 1;
      isLegal = false;
      break;
    case 'noball':
      extraType = 'noball';
      runsExtras = 1;
      runsBatter = rng() < 0.35 ? 4 : rng() < 0.5 ? 1 : 0;
      isLegal = false;
      break;
    case 'wicket': {
      isWicket = true;
      const types = ['caught', 'caught', 'bowled', 'lbw', 'run out', 'stumped'];
      wicketType = types[Math.floor(rng() * types.length)];
      dismissedBatter = batter;
      const bowlingTeamFielders = inn.bowlingRoster.filter((n) => n !== bowler);
      fielder = bowlingTeamFielders[Math.floor(rng() * bowlingTeamFielders.length)] || bowler;
      break;
    }
    default:
      runsBatter = 1;
  }

  const runsTotal = runsBatter + runsExtras;
  const newLegalBalls = inn.legalBalls + (isLegal ? 1 : 0);
  const newScoreRuns = inn.runs + runsTotal;
  const newScoreWickets = inn.wickets + (isWicket ? 1 : 0);
  const ballInOver = legalInThisOver + (isLegal ? 1 : 0);
  const oversDisplay = formatOvers(newLegalBalls);
  const runRate = calculateRunRate(newScoreRuns, newLegalBalls);

  const partial = {
    batter,
    nonStriker,
    bowler,
    runsBatter,
    runsExtras,
    runsTotal,
    extraType,
    isWicket,
    wicketType,
    dismissedBatter,
    fielder
  };

  return {
    match_id: match.id,
    cycle: Number(match.cycle || 1),
    seq: nextSeq,
    innings: innNum,
    over_num: overNum,
    ball_in_over: Math.max(1, ballInOver),
    legal_ball_num: newLegalBalls,
    is_legal: isLegal ? 1 : 0,
    batter,
    non_striker: nonStriker,
    bowler,
    runs_batter: runsBatter,
    runs_extras: runsExtras,
    runs_total: runsTotal,
    extra_type: extraType,
    is_wicket: isWicket ? 1 : 0,
    wicket_type: wicketType,
    dismissed_batter: dismissedBatter,
    fielder,
    score_runs: newScoreRuns,
    score_wickets: newScoreWickets,
    overs_display: oversDisplay,
    run_rate: runRate,
    description: buildBallDescription(partial),
    commentary: null,
    commentary_source: null,
    created_at: new Date().toISOString()
  };
}

export function buildMatchFacts(scorecard) {
  const active = scorecard.activeInnings;
  const allBatsmen = [];
  const allBowlers = [];
  const allOvers = [];

  for (const inn of scorecard.innings) {
    if (inn.legalBalls === 0 && inn.runs === 0 && inn.wickets === 0) continue;
    for (const b of inn.batsmen) {
      allBatsmen.push({
        team: inn.battingShort,
        innings: inn.innings,
        name: b.name,
        runs: b.runs,
        balls: b.balls,
        fours: b.fours,
        sixes: b.sixes,
        strikeRate: b.strikeRate,
        out: b.out,
        dismissal: b.dismissal
      });
    }
    for (const bw of inn.bowlers) {
      allBowlers.push({
        team: inn.bowlingShort,
        innings: inn.innings,
        name: bw.name,
        wickets: bw.wickets,
        runs: bw.runs,
        overs: bw.overs,
        economy: bw.economy,
        maidens: bw.maidens,
        dots: bw.dots
      });
    }
    for (const ov of inn.overSummaries) {
      allOvers.push({
        innings: inn.innings,
        over: ov.over,
        bowler: ov.bowler,
        runs: ov.runs,
        wickets: ov.wickets,
        completed: ov.completed,
        bucket: ov.bucket
      });
    }
  }

  const topScorers = [...allBatsmen].sort((a, b) => b.runs - a.runs || a.balls - b.balls);
  const topWicketTakers = [...allBowlers].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs);
  const biggestOvers = [...allOvers].sort((a, b) => b.runs - a.runs);
  const totalFours = scorecard.innings.reduce((acc, i) => acc + i.fours, 0);
  const totalSixes = scorecard.innings.reduce((acc, i) => acc + i.sixes, 0);
  const totalExtras = scorecard.innings.reduce((acc, i) => acc + i.extras.total, 0);
  const totalWickets = scorecard.innings.reduce((acc, i) => acc + i.wickets, 0);

  return {
    matchId: scorecard.matchId,
    title: scorecard.title,
    venue: scorecard.venue,
    phase: scorecard.phase,
    resultText: scorecard.resultText,
    oversLimit: scorecard.oversLimit,
    currentInnings: scorecard.currentInnings,
    target: scorecard.target,
    requiredRuns: scorecard.requiredRuns,
    remainingBalls: scorecard.remainingBalls,
    requiredRunRate: scorecard.requiredRunRate,
    activeScore: {
      team: active.battingTeam,
      short: active.battingShort,
      runs: active.runs,
      wickets: active.wickets,
      overs: active.overs,
      runRate: active.runRate,
      fours: active.fours,
      sixes: active.sixes,
      extras: active.extras.total
    },
    inningsSummary: scorecard.innings
      .filter((i) => i.legalBalls > 0 || i.runs > 0 || i.wickets > 0)
      .map((i) => ({
        innings: i.innings,
        team: i.battingTeam,
        short: i.battingShort,
        runs: i.runs,
        wickets: i.wickets,
        overs: i.overs,
        runRate: i.runRate,
        fours: i.fours,
        sixes: i.sixes,
        extras: i.extras.total,
        completed: i.completed
      })),
    totals: {
      fours: totalFours,
      sixes: totalSixes,
      boundaries: totalFours + totalSixes,
      extras: totalExtras,
      wickets: totalWickets,
      runs: scorecard.innings.reduce((acc, i) => acc + i.runs, 0)
    },
    striker: active.striker
      ? { name: active.striker.name, runs: active.striker.runs, balls: active.striker.balls, strikeRate: active.striker.strikeRate }
      : null,
    nonStriker: active.nonStriker
      ? { name: active.nonStriker.name, runs: active.nonStriker.runs, balls: active.nonStriker.balls, strikeRate: active.nonStriker.strikeRate }
      : null,
    currentBowler: active.currentBowler
      ? {
          name: active.currentBowler.name,
          overs: active.currentBowler.overs,
          runs: active.currentBowler.runs,
          wickets: active.currentBowler.wickets,
          economy: active.currentBowler.economy
        }
      : null,
    topScorers: topScorers.slice(0, 5),
    topWicketTakers: topWicketTakers.slice(0, 5),
    biggestOvers: biggestOvers.slice(0, 3),
    allBatsmen,
    allBowlers,
    allOvers,
    fallOfWickets: scorecard.innings.flatMap((i) =>
      i.fallOfWickets.map((f) => ({ innings: i.innings, team: i.battingShort, ...f }))
    ),
    lastBall: scorecard.lastBall
      ? {
          seq: scorecard.lastBall.seq,
          over: scorecard.lastBall.over,
          batter: scorecard.lastBall.batter,
          bowler: scorecard.lastBall.bowler,
          runsTotal: scorecard.lastBall.runsTotal,
          isWicket: scorecard.lastBall.isWicket,
          description: scorecard.lastBall.description
        }
      : null
  };
}
