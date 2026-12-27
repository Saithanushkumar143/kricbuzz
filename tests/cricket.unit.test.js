import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMatchFacts,
  calculateRunRate,
  computeScorecard,
  formatOvers,
  getBucketForRuns,
  scorePrediction
} from '../server/cricket.js';

const TEST_ROSTER_A = [
  { name: 'Batter One', role: 'bat', isBowler: false },
  { name: 'Batter Two', role: 'bat', isBowler: false },
  { name: 'Allrounder One', role: 'ar', isBowler: true }
];
const TEST_ROSTER_B = [
  { name: 'Bowler One', role: 'bowl', isBowler: true },
  { name: 'Bowler Two', role: 'bowl', isBowler: true }
];
import { SlidingWindowRateLimiter } from '../server/rateLimit.js';
import { createDatabase } from '../server/db.js';
import { buildGroundedInningsSummary, createAIService, verifyAnswerNumbers } from '../server/ai.js';
import {
  buildRssFallbackDetail,
  computeMatchDelta,
  extractCricbuzzWinProbability,
  parseCricinfoRss,
  parseEspnSummaryDetail
} from '../server/worldMatches.js';
import {
  analyzeViewerPatterns,
  applyMatchViewToState,
  createEmptyViewerState,
  getForYouRecommendations
} from '../client/src/viewerPreferences.js';
import { detectImportantSegment } from '../client/src/matchAlerts.js';

function makeTestMatch() {
  return {
    id: 'unit-match',
    title: 'IND vs AUS',
    venue: 'Test Ground',
    format: 'T5',
    overs_limit: 5,
    status: 'live',
    cycle: 1,
    team_a: 'Team Alpha',
    team_a_short: 'ALP',
    team_b: 'Team Beta',
    team_b_short: 'BET',
    batting_first: 'ALP',
    batting_second: 'BET',
    team_a_roster: JSON.stringify(TEST_ROSTER_A),
    team_b_roster: JSON.stringify(TEST_ROSTER_B)
  };
}

describe('Cricket scoring engine', () => {
  it('formats overs using legal balls only', () => {
    assert.equal(formatOvers(0), '0.0');
    assert.equal(formatOvers(1), '0.1');
    assert.equal(formatOvers(5), '0.5');
    assert.equal(formatOvers(6), '1.0');
    assert.equal(formatOvers(13), '2.1');
  });

  it('calculates run rate accurately including 0 balls edge case', () => {
    assert.equal(calculateRunRate(0, 0), 0);
    assert.equal(calculateRunRate(12, 6), 12);
    assert.equal(calculateRunRate(25, 12), 12.5);
    assert.equal(calculateRunRate(10, 3), 20);
  });

  it('does not count wides or no-balls as legal balls in overs', () => {
    const match = makeTestMatch();
    const balls = [
      {
        seq: 1, cycle: 1, innings: 1, over_num: 1, ball_in_over: 1, legal_ball_num: 1, is_legal: 1,
        batter: 'Rohit Sharma', non_striker: 'Yashasvi Jaiswal', bowler: 'Pat Cummins',
        runs_batter: 4, runs_extras: 0, runs_total: 4, extra_type: null, is_wicket: 0,
        score_runs: 4, score_wickets: 0, overs_display: '0.1', run_rate: 24, description: 'Four'
      },
      {
        seq: 2, cycle: 1, innings: 1, over_num: 1, ball_in_over: 1, legal_ball_num: 1, is_legal: 0,
        batter: 'Yashasvi Jaiswal', non_striker: 'Rohit Sharma', bowler: 'Pat Cummins',
        runs_batter: 0, runs_extras: 1, runs_total: 1, extra_type: 'wide', is_wicket: 0,
        score_runs: 5, score_wickets: 0, overs_display: '0.1', run_rate: 30, description: 'Wide'
      },
      {
        seq: 3, cycle: 1, innings: 1, over_num: 1, ball_in_over: 1, legal_ball_num: 1, is_legal: 0,
        batter: 'Rohit Sharma', non_striker: 'Yashasvi Jaiswal', bowler: 'Pat Cummins',
        runs_batter: 2, runs_extras: 1, runs_total: 3, extra_type: 'noball', is_wicket: 0,
        score_runs: 8, score_wickets: 0, overs_display: '0.1', run_rate: 48, description: 'No ball'
      },
      {
        seq: 4, cycle: 1, innings: 1, over_num: 1, ball_in_over: 2, legal_ball_num: 2, is_legal: 1,
        batter: 'Rohit Sharma', non_striker: 'Yashasvi Jaiswal', bowler: 'Pat Cummins',
        runs_batter: 6, runs_extras: 0, runs_total: 6, extra_type: null, is_wicket: 0,
        score_runs: 14, score_wickets: 0, overs_display: '0.2', run_rate: 42, description: 'Six'
      }
    ];
    const sc = computeScorecard(match, balls);
    assert.equal(sc.activeInnings.runs, 14);
    assert.equal(sc.activeInnings.wickets, 0);
    assert.equal(sc.activeInnings.legalBalls, 2);
    assert.equal(sc.activeInnings.overs, '0.2');
    assert.equal(sc.activeInnings.runRate, 42);
    assert.equal(sc.activeInnings.extras.wides, 1);
    assert.equal(sc.activeInnings.extras.noBalls, 1);
    assert.equal(sc.activeInnings.extras.total, 2);
  });

  it('scores predictions accurately: 10 exact, 3 adjacent, 0 otherwise', () => {
    assert.equal(getBucketForRuns(0), '0-5');
    assert.equal(getBucketForRuns(5), '0-5');
    assert.equal(getBucketForRuns(6), '6-10');
    assert.equal(getBucketForRuns(10), '6-10');
    assert.equal(getBucketForRuns(11), '11+');
    assert.equal(getBucketForRuns(24), '11+');

    assert.equal(scorePrediction('0-5', 4).points, 10);
    assert.equal(scorePrediction('0-5', 8).points, 3);
    assert.equal(scorePrediction('0-5', 14).points, 0);
    assert.equal(scorePrediction('6-10', 9).points, 10);
    assert.equal(scorePrediction('6-10', 2).points, 3);
    assert.equal(scorePrediction('6-10', 18).points, 3);
    assert.equal(scorePrediction('11+', 15).points, 10);
    assert.equal(scorePrediction('11+', 7).points, 3);
    assert.equal(scorePrediction('11+', 3).points, 0);
  });
});

describe('SlidingWindowRateLimiter', () => {
  it('allows 5 messages in 10 seconds and blocks the 6th', () => {
    const limiter = new SlidingWindowRateLimiter(5, 10_000);
    const t0 = 1000;
    for (let i = 0; i < 5; i += 1) {
      assert.equal(limiter.check('u1:demo', t0 + i * 100).allowed, true);
    }
    const sixth = limiter.check('u1:demo', t0 + 500);
    assert.equal(sixth.allowed, false);
    assert.ok(sixth.retryAfterSec >= 1);

    // After 10s window slides past t0, another message succeeds
    assert.equal(limiter.check('u1:demo', t0 + 10_001).allowed, true);
  });
});

describe('AI grounding, guardrails, moderation & summary', () => {
  const ai = createAIService();

  it('catches invented numbers via verifyAnswerNumbers', () => {
    const facts = { topScorers: [{ name: 'Rohit Sharma', runs: 28, balls: 14, strikeRate: 200 }] };
    assert.equal(verifyAnswerNumbers('Rohit Sharma scored 28 off 14 balls.', facts).valid, true);
    const hallucinated = verifyAnswerNumbers('Rohit Sharma scored 52 off 14 balls.', facts);
    assert.equal(hallucinated.valid, false);
    assert.equal(hallucinated.invalidNumber, '52');
  });

  it('blocks abusive chat messages and allows normal cricket banter', async () => {
    assert.equal((await ai.moderateChat('What a fantastic yorker by Bumrah!')).allowed, true);
    assert.equal((await ai.moderateChat('Bad over, come back stronger!')).allowed, true);
    assert.equal((await ai.moderateChat('you are such a f*cking idiot')).allowed, false);
    assert.equal((await ai.moderateChat('free crypto double your money bit.ly/scam')).allowed, false);
  });

  it('answers grounded top scorer question and refuses out-of-scope questions', async () => {
    const match = makeTestMatch();
    const sc = computeScorecard(match, [
      {
        seq: 1, cycle: 1, innings: 1, over_num: 1, ball_in_over: 1, legal_ball_num: 1, is_legal: 1,
        batter: 'Rohit Sharma', non_striker: 'Yashasvi Jaiswal', bowler: 'Pat Cummins',
        runs_batter: 6, runs_extras: 0, runs_total: 6, extra_type: null, is_wicket: 0,
        score_runs: 6, score_wickets: 0, overs_display: '0.1', run_rate: 36, description: 'Six!'
      },
      {
        seq: 2, cycle: 1, innings: 1, over_num: 1, ball_in_over: 2, legal_ball_num: 2, is_legal: 1,
        batter: 'Rohit Sharma', non_striker: 'Yashasvi Jaiswal', bowler: 'Pat Cummins',
        runs_batter: 4, runs_extras: 0, runs_total: 4, extra_type: null, is_wicket: 0,
        score_runs: 10, score_wickets: 0, overs_display: '0.2', run_rate: 30, description: 'Four!'
      }
    ]);
    const facts = buildMatchFacts(sc);

    const ans = await ai.askMatch('Who is the top scorer?', facts);
    assert.equal(ans.refused, false);
    assert.match(ans.answer, /Rohit Sharma/);
    assert.match(ans.answer, /10/);

    const refused = await ai.askMatch('What is the weather forecast tomorrow?', facts);
    assert.equal(refused.refused, true);
    assert.match(refused.answer, /can't answer/i);

    const sum = buildGroundedInningsSummary(sc.innings[0]);
    assert.equal(sum.highlights.length, 3);
  });
});

describe('World cricket RSS parser', () => {
  it('parses ESPNcricinfo RSS XML items into normalized live match cards', () => {
    const sampleXml = `<?xml version="1.0" encoding="utf-8"?>
      <rss version="2.0"><channel>
        <item>
          <title>India 142/3 * v Sri Lanka</title>
          <description>India chose to bat</description>
          <link>https://www.espncricinfo.com/series/ind-sl</link>
          <pubDate>Thu, 24 Dec 2026 13:30:00 GMT</pubDate>
        </item>
        <item>
          <title>Melbourne Renegades 188/6 v Hobart Hurricanes 175/8</title>
          <description>Melbourne Renegades won by 13 runs</description>
          <link>https://www.espncricinfo.com/series/bbl</link>
        </item>
      </channel></rss>`;
    const parsed = parseCricinfoRss(sampleXml);
    assert.equal(parsed.length, 2);
    assert.equal(parsed[0].state, 'live');
    assert.equal(parsed[0].source, 'espncricinfo_rss');
    assert.equal(parsed[1].state, 'result');
    assert.deepEqual(parsed[0].teams, ['IND', 'SL']);

    const fb = buildRssFallbackDetail(parsed[0], 'HTTP 403');
    assert.equal(fb.source, 'espncricinfo_rss_summary');
    assert.equal(fb.limitedDetails, true);
    assert.equal(fb.activeInnings.runs, 142);
    assert.equal(fb.activeInnings.wickets, 3);
    assert.equal(fb.activeInnings.battingShort, 'IND');
  });

  it('computes compact delta events for low-latency ball pushes', () => {
    const prev = { activeInnings: { battingShort: 'IND', runs: 100, wickets: 2, overs: '10.1' }, commentary: [{ id: '1' }], status: 'Live', state: 'live' };
    const four = { activeInnings: { battingShort: 'IND', runs: 104, wickets: 2, overs: '10.2' }, commentary: [{ id: '2' }], status: 'Live', state: 'live' };
    const wkt = { activeInnings: { battingShort: 'IND', runs: 104, wickets: 3, overs: '10.3' }, commentary: [{ id: '3' }], status: 'Live', state: 'live' };
    const same = { activeInnings: { battingShort: 'IND', runs: 100, wickets: 2, overs: '10.1' }, commentary: [{ id: '1' }], status: 'Live', state: 'live' };

    assert.equal(computeMatchDelta(prev, same).changed, false);
    assert.equal(computeMatchDelta(prev, four).ballEvent, 'FOUR!');
    assert.equal(computeMatchDelta(four, wkt).ballEvent, 'WICKET!');
  });

  it('derives per-ball runs and wickets from scoreValue/playType rather than over totals in ESPN summary', () => {
    const summary = {
      header: {
        competitions: [
          {
            description: 'Elite, Group B',
            status: { type: { state: 'in', description: 'Live' } },
            competitors: [
              {
                order: 1,
                team: { id: '1', displayName: 'Jharkhand', abbreviation: 'JHK' },
                linescores: [{ period: 1, runs: 119, wickets: 2, isBatting: true, statistics: { categories: [{ stats: [{ name: 'overs', displayValue: '23.0' }] }] } }]
              },
              {
                order: 2,
                team: { id: '2', displayName: 'Hyderabad', abbreviation: 'HYD' },
                linescores: []
              }
            ]
          }
        ]
      },
      rosters: []
    };
    // Every item carries over.runs=7 (over total) and over.wickets=1 (over total)
    const pbpItems = [
      { id: '1', period: 1, scoreValue: 1, playType: { description: 'run' }, shortText: 'Ashwin to Singh, 1 run', over: { number: 23, ball: 1, actual: 22.1, runs: 7, wickets: 1 } },
      { id: '2', period: 1, scoreValue: 4, playType: { description: 'four' }, shortText: 'Ashwin to Kushagra, FOUR', over: { number: 23, ball: 2, actual: 22.2, runs: 7, wickets: 1 } },
      { id: '3', period: 1, scoreValue: 0, playType: { description: 'no run' }, shortText: 'Ashwin to Kushagra, no run', over: { number: 23, ball: 3, actual: 22.3, runs: 7, wickets: 1 } },
      { id: '4', period: 1, scoreValue: 0, playType: { description: 'out' }, shortText: 'Ashwin to Kushagra, OUT', over: { number: 23, ball: 4, actual: 22.4, runs: 7, wickets: 1 } },
      { id: '5', period: 1, scoreValue: 1, playType: { description: 'wide' }, shortText: 'Ashwin to Singh, 1 wide', over: { number: 23, ball: 5, actual: 22.4, runs: 7, wickets: 1, wide: 1 } },
      { id: '6', period: 1, scoreValue: 1, playType: { description: 'run' }, shortText: 'Ashwin to Singh, 1 run', over: { number: 23, ball: 6, actual: 22.5, runs: 7, wickets: 1 } }
    ];

    const detail = parseEspnSummaryDetail('1546910', summary, pbpItems);
    const ov23 = detail.recentOvers.find((o) => o.over === 23);
    assert.ok(ov23);
    assert.deepEqual(ov23.balls.map((b) => b.label), ['1', '4', '•', 'W', 'WD', '1']);
    assert.equal(ov23.balls[0].isWicket, false);
    assert.equal(ov23.balls[1].isFour, true);
    assert.equal(ov23.balls[3].isWicket, true);
    assert.equal(detail.commentary[0].event, '1 run');
  });
});

describe('Viewer pattern analysis & For You recommendations', () => {
  it('tracks watched series, formats, and teams and recommends matching series/matches', () => {
    const bblMatch = {
      id: '1545509',
      title: 'Sydney Sixers v Brisbane Heat',
      series: 'Big Bash League',
      format: 'T20',
      state: 'live',
      teamInfo: [{ name: 'Sydney Sixers' }, { name: 'Brisbane Heat' }]
    };
    const testMatch = {
      id: '1528713',
      title: 'Australia v New Zealand',
      series: 'New Zealand tour of Australia 2026/27',
      format: 'Test',
      state: 'live',
      teamInfo: [{ name: 'Australia' }, { name: 'New Zealand' }]
    };
    const islMatch = {
      id: '999',
      title: 'Mumbai v Kolkata',
      series: 'Indian Street Premier League',
      format: 'T10',
      state: 'upcoming',
      teamInfo: [{ name: 'Mumbai' }, { name: 'Kolkata' }]
    };

    let state = createEmptyViewerState();
    state = applyMatchViewToState(state, bblMatch);
    state = applyMatchViewToState(state, bblMatch);
    state = applyMatchViewToState(state, testMatch);

    const patterns = analyzeViewerPatterns(state);
    assert.equal(patterns.totalViews, 3);
    assert.equal(patterns.favoriteSeries, 'Big Bash League');
    assert.equal(patterns.favoriteFormat, 'T20');
    assert.equal(patterns.topSeries[0].sharePct, 67);

    // Isolated For You feed excludes unrelated series (Indian Street Premier League)
    const recs = getForYouRecommendations([islMatch, testMatch, bblMatch], state);
    assert.equal(recs.enabled, true);
    assert.equal(recs.hasSignals, true);
    assert.equal(recs.recommendedMatches.length, 2);
    assert.equal(recs.recommendedMatches[0].id, '1545509');
    assert.ok(recs.recommendedMatches[0].reasons[0].includes('Watched 2 times'));
    assert.equal(recs.recommendedSeries[0].name, 'Big Bash League');

    // Disabling recommendations pauses the isolated For You feed
    const paused = getForYouRecommendations([islMatch, testMatch, bblMatch], {
      ...state,
      settings: { ...state.settings, enabled: false }
    });
    assert.equal(paused.enabled, false);
    assert.equal(paused.recommendedMatches.length, 0);
  });
});

describe('Isolated internet match prediction & real-match AI service', () => {
  it('extracts and aligns isolated Cricbuzz winProbability per matchId', () => {
    const html = String.raw`...\"winProbability\":{\"matchId\":151239,\"drawTiePercent\":20,\"team1\":{\"id\":4,\"percent\":31,\"name\":\"Australia\",\"shortName\":\"AUS\"},\"team2\":{\"id\":13,\"percent\":49,\"name\":\"New Zealand\",\"shortName\":\"NZ\"}}...`;
    const pred = extractCricbuzzWinProbability(
      html,
      { name: 'New Zealand', short: 'NZ' },
      { name: 'Australia', short: 'AUS' },
      '1528713',
      'https://www.cricbuzz.com/live-cricket-scores/151239/aus-vs-nz'
    );
    assert.ok(pred);
    assert.equal(pred.available, true);
    assert.equal(pred.matchId, '1528713');
    // Swapped order aligned to match team1=NZ (49%), team2=AUS (31%)
    assert.equal(pred.team1Short, 'NZ');
    assert.equal(pred.team1Pct, 49);
    assert.equal(pred.team2Short, 'AUS');
    assert.equal(pred.team2Pct, 31);
    assert.equal(pred.drawPct, 20);
    assert.equal(pred.favoriteTeam, 'NZ');
    assert.equal(pred.source, 'Cricbuzz Live Predictor');
  });

  it('supports askRealMatch and generateRealBallCommentary with grounded guardrails', async () => {
    const ai = createAIService();
    const detail = {
      id: '1528713',
      title: 'Australia vs New Zealand',
      status: 'Live',
      activeInnings: {
        battingTeam: 'New Zealand',
        battingShort: 'NZ',
        runs: 210,
        wickets: 4,
        overs: '42.0',
        runRate: 5.0
      },
      innings: [],
      commentary: [],
      prediction: {
        available: true,
        matchId: '1528713',
        team1Name: 'New Zealand',
        team1Pct: 49,
        team2Name: 'Australia',
        team2Pct: 31,
        drawPct: 20,
        source: 'Cricbuzz Live Predictor'
      }
    };

    const guarded = await ai.askRealMatch('What is the weather tomorrow?', detail, () => ({
      answer: 'I cannot answer that from the live match data.',
      refused: true
    }));
    assert.equal(guarded.refused, true);
    assert.equal(guarded.source, 'guardrail');

    const comm = await ai.generateRealBallCommentary(
      { text: 'Starc to Williamson, FOUR through covers', oversActual: '42.1', event: 'four', runs: 4 },
      { matchTitle: 'Australia vs New Zealand', battingShort: 'NZ', scoreLine: '214/4' }
    );
    assert.ok(comm.text.includes('FOUR'));
  });
});

describe('In-app important match segment detector', () => {
  const baseMatch = (overrides = {}) => ({
    matchId: '999',
    title: 'India vs Australia',
    status: 'India need 30 off 18 balls',
    team1: { name: 'India', short: 'IND' },
    team2: { name: 'Australia', short: 'AUS' },
    activeInnings: { inningsNumber: 2, battingShort: 'IND', runs: 150, wickets: 3, overs: '17.0' },
    recentOvers: [{ over: 17, balls: [{ over: 17, ballNum: 6, label: '1' }] }],
    latestBall: { over: 17, ballNum: 6, label: '1', kind: 'run', text: '1 run' },
    commentary: [{ id: 'c1', over: 17, players: 'Starc to Kohli', event: '1 run', isWicket: false, isSix: false, isFour: false }],
    ...overrides
  });

  it('ignores initial baseline snapshot and routine deliveries', () => {
    const snap1 = baseMatch();
    assert.equal(detectImportantSegment(null, snap1), null);
    assert.equal(detectImportantSegment(snap1, snap1), null);

    const single = baseMatch({
      activeInnings: { inningsNumber: 2, battingShort: 'IND', runs: 151, wickets: 3, overs: '17.1' },
      recentOvers: [{ over: 18, balls: [{ over: 18, ballNum: 1, label: '1' }] }],
      latestBall: { over: 18, ballNum: 1, label: '1', kind: 'run', text: '1 run' },
      commentary: [{ id: 'c2', over: 18, players: 'Cummins to Kohli', event: '1 run', isWicket: false, isSix: false, isFour: false }]
    });
    assert.equal(detectImportantSegment(snap1, single), null);
  });

  it('detects four, six, wicket, and no-ball alerts accurately', () => {
    const start = baseMatch();

    const four = baseMatch({
      activeInnings: { inningsNumber: 2, battingShort: 'IND', runs: 154, wickets: 3, overs: '17.1' },
      recentOvers: [{ over: 18, balls: [{ over: 18, ballNum: 1, label: '4', isFour: true }] }],
      latestBall: { over: 18, ballNum: 1, label: '4', kind: 'four', text: 'Four' },
      commentary: [{ id: 'c2', over: 18, players: 'Cummins to Kohli', event: 'FOUR', isWicket: false, isSix: false, isFour: true }]
    });
    assert.equal(detectImportantSegment(start, four)?.kind, 'four');

    const six = baseMatch({
      activeInnings: { inningsNumber: 2, battingShort: 'IND', runs: 156, wickets: 3, overs: '17.1' },
      recentOvers: [{ over: 18, balls: [{ over: 18, ballNum: 1, label: '6', isSix: true }] }],
      latestBall: { over: 18, ballNum: 1, label: '6', kind: 'six', text: 'Six' },
      commentary: [{ id: 'c3', over: 18, players: 'Cummins to Kohli', event: 'SIX', isWicket: false, isSix: true, isFour: false }]
    });
    assert.equal(detectImportantSegment(start, six)?.kind, 'six');

    const wkt = baseMatch({
      activeInnings: { inningsNumber: 2, battingShort: 'IND', runs: 150, wickets: 4, overs: '17.1' },
      recentOvers: [{ over: 18, balls: [{ over: 18, ballNum: 1, label: 'W', isWicket: true }] }],
      latestBall: { over: 18, ballNum: 1, label: 'W', kind: 'wicket', text: 'Wicket' },
      commentary: [{ id: 'c4', over: 18, players: 'Cummins to Kohli', event: 'OUT', dismissal: 'Kohli b Cummins 64', isWicket: true, isSix: false, isFour: false }]
    });
    const wktAlert = detectImportantSegment(start, wkt);
    assert.equal(wktAlert?.kind, 'wicket');
    assert.equal(wktAlert?.badge, 'W');

    const noball = baseMatch({
      activeInnings: { inningsNumber: 2, battingShort: 'IND', runs: 155, wickets: 3, overs: '17.0' },
      recentOvers: [{ over: 18, balls: [{ over: 18, ballNum: 1, label: '4nb', isNoBall: true }] }],
      latestBall: { over: 18, ballNum: 1, label: '4nb', kind: 'noball', text: 'No ball' },
      commentary: [{ id: 'c5', over: 18, players: 'Cummins to Kohli', event: 'No ball, 4 runs', isWicket: false, isSix: false, isFour: false }]
    });
    const nbAlert = detectImportantSegment(start, noball);
    assert.equal(nbAlert?.kind, 'noball');
    assert.equal(nbAlert?.title, 'No ball + Four!');
  });
});

describe('Shared temporary DB commentary cache across users', () => {
  it('stores and serves the exact same commentary for all users viewing a match', () => {
    const db = createDatabase(':memory:');
    db.saveCachedWorldCommentary([
      {
        cacheKey: '1528713:42.1:FOUR',
        matchId: '1528713',
        text: 'Williamson creams Starc through cover for a crisp boundary.',
        aiSource: 'gemini'
      }
    ]);
    const cached = db.getCachedWorldCommentary('1528713');
    assert.equal(
      cached['1528713:42.1:FOUR']?.text,
      'Williamson creams Starc through cover for a crisp boundary.'
    );
    assert.equal(cached['1528713:42.1:FOUR']?.aiSource, 'gemini');
    assert.deepEqual(db.getCachedWorldCommentary('9999999'), {});
    db.close();
  });
});
