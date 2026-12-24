import { config } from './config.js';

const CRICINFO_RSS_URL = 'https://static.cricinfo.com/rss/livescores.xml';
const MATCH_JSON_URL = (id) => `https://www.espncricinfo.com/ci/engine/match/${encodeURIComponent(id)}.json`;
const LIST_CACHE_TTL_MS = 15_000;
const DETAIL_CACHE_TTL_MS = 8_000;
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const PRIORITY_TEAMS = [
  'india',
  'australia',
  'england',
  'pakistan',
  'south africa',
  'new zealand',
  'sri lanka',
  'west indies',
  'bangladesh',
  'afghanistan',
  'renegades',
  'hurricanes',
  'strikers',
  'sixers',
  'scorchers',
  'stars',
  'thunder',
  'heat'
];

function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&bull;/g, '•')
    .trim();
}

function stripHtml(html) {
  return decodeXmlEntities(String(html || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function extractTag(block, tag) {
  const regex = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i');
  const m = block.match(regex);
  return m ? decodeXmlEntities(m[1]) : '';
}

function extractMatchIdFromUrl(url) {
  const m = String(url || '').match(/match\/(\d+)\.html/i);
  return m ? m[1] : null;
}

function inferStateFromText(title, desc) {
  const combined = `${title} ${desc}`.toLowerCase();
  if (/won by|match tied|no result|abandoned|drawn/.test(combined)) return 'result';
  if (title.includes('*') || /\d+\/\d+|\b\d+\s*\*/.test(title) || /need|trail|lead|opt to|chose to|live/.test(combined)) {
    return 'live';
  }
  return 'upcoming';
}

function extractTeamShorts(title) {
  const cleaned = title.replace(/\d+(?:\/\d+)?\s*\*?/g, '').replace(/\([^)]*\)/g, '');
  const parts = cleaned.split(/\s+v(?:s)?\.?\s+/i);
  if (parts.length < 2) return [];
  return parts.slice(0, 2).map((p) => {
    const words = p
      .replace(/[^a-zA-Z\s]/g, '')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    if (words.length === 0) return 'TM';
    if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
    return words
      .slice(0, 3)
      .map((w) => w[0])
      .join('')
      .toUpperCase();
  });
}

function scorePriority(title) {
  const lower = title.toLowerCase();
  const isIntlPair =
    /\bindia\b/.test(lower) &&
    /(sri lanka|australia|england|pakistan|south africa|new zealand|west indies|bangladesh|afghanistan)/.test(lower);
  if (isIntlPair) return 100;
  let score = 0;
  for (let i = 0; i < PRIORITY_TEAMS.length; i += 1) {
    if (lower.includes(PRIORITY_TEAMS[i])) {
      score += PRIORITY_TEAMS.length - i;
    }
  }
  if (title.includes('*')) score += 5;
  return score;
}

export function parseCricinfoRss(xml) {
  const items = [];
  const itemMatches = String(xml || '').match(/<item>[\s\S]*?<\/item>/gi) || [];

  for (let i = 0; i < itemMatches.length; i += 1) {
    const raw = itemMatches[i];
    const title = extractTag(raw, 'title').replace(/\s+/g, ' ').trim();
    const description = extractTag(raw, 'description').replace(/\s+/g, ' ').trim();
    const link = extractTag(raw, 'link').trim();
    const guid = extractTag(raw, 'guid').trim();
    const pubDate = extractTag(raw, 'pubDate');
    if (!title) continue;

    const cricinfoId = extractMatchIdFromUrl(guid || link) || `rss-${i}`;
    items.push({
      id: cricinfoId,
      title,
      status: description && description !== title ? description : title.includes('*') ? 'Live in progress' : 'Live score update',
      state: inferStateFromText(title, description),
      format: /test/i.test(title) ? 'Test' : /odi/i.test(title) ? 'ODI' : 'Live',
      teams: extractTeamShorts(title),
      url: link || `https://www.espncricinfo.com/ci/engine/match/${cricinfoId}.html`,
      updatedAt: pubDate || new Date().toISOString(),
      source: 'espncricinfo_rss',
      _priority: scorePriority(title)
    });
  }

  return items
    .sort((a, b) => b._priority - a._priority)
    .map(({ _priority, ...rest }) => rest);
}

function normalizeRecentBallChip(rawBall) {
  const extras = String(rawBall.extras || '').trim().toLowerCase();
  const val = stripHtml(String(rawBall.ball ?? ''));
  const isDot = val === '•' || val === '' || val === '0';
  const isWicket = /w/i.test(extras) && extras !== 'wd';
  const label = isWicket
    ? 'W'
    : extras === 'wd'
    ? (val && !isDot && val !== '1' ? `${val}wd` : 'WD')
    : extras === 'nb'
    ? (val && !isDot ? `${val}nb` : 'NB')
    : extras === 'lb'
    ? `${val || 1}lb`
    : extras === 'b'
    ? `${val || 1}b`
    : isDot
    ? '•'
    : val;

  return {
    over: Number(rawBall.over_number || 0),
    ballNum: Number(rawBall.ball_number || 0),
    label,
    isWicket: label.toUpperCase() === 'W',
    isSix: label === '6',
    isFour: label === '4',
    isExtra: Boolean(extras && extras !== '' && !isWicket)
  };
}

export function parseCricinfoMatchJson(matchId, raw) {
  const teams = Array.isArray(raw.team) ? raw.team : [];
  const teamById = new Map(
    teams.map((t) => [
      String(t.team_id),
      {
        id: String(t.team_id),
        name: t.team_name || t.team_short_name || 'Team',
        short: t.team_abbreviation || (t.team_name || 'TM').slice(0, 3).toUpperCase()
      }
    ])
  );

  const liveInn = raw.live?.innings || null;
  const allInnings = Array.isArray(raw.innings) ? raw.innings : [];
  const parsedInnings = allInnings.map((inn, idx) => {
    const batTeam = teamById.get(String(inn.batting_team_id)) || {
      id: String(inn.batting_team_id || idx),
      name: inn.team_name || `Innings ${idx + 1}`,
      short: inn.team_abbreviation || `I${idx + 1}`
    };
    return {
      inningsNumber: Number(inn.innings_number || idx + 1),
      battingTeam: batTeam.name,
      battingShort: batTeam.short,
      runs: Number(inn.runs ?? 0),
      wickets: Number(inn.wickets ?? 0),
      overs: String(inn.overs ?? '0.0'),
      overLimit: inn.over_limit ? String(inn.over_limit) : null,
      runRate: Number(inn.run_rate ?? 0),
      isCurrent: Boolean(inn.live_current === 1 || inn.live_current_name === 'current innings'),
      eventName: inn.event_name || null
    };
  });

  const activeBatTeam = liveInn
    ? teamById.get(String(liveInn.batting_team_id)) || teams[0]
    : teams[0];
  const activeBowlTeam = liveInn
    ? teamById.get(String(liveInn.bowling_team_id)) || teams[1]
    : teams[1];

  const centreBatting = Array.isArray(raw.centre?.batting) ? raw.centre.batting : [];
  const centreBowling = Array.isArray(raw.centre?.bowling) ? raw.centre.bowling : [];

  // Map extra stats from live.batting / live.bowling by player_id
  const liveBatStats = new Map(
    (Array.isArray(raw.live?.batting) ? raw.live.batting : []).map((b) => [String(b.player_id), b])
  );
  const liveBowlStats = new Map(
    (Array.isArray(raw.live?.bowling) ? raw.live.bowling : []).map((b) => [String(b.player_id), b])
  );

  const batters = centreBatting.map((b) => {
    const extra = liveBatStats.get(String(b.player_id)) || {};
    return {
      id: String(b.player_id || b.known_as),
      name: b.known_as || b.popular_name || 'Batter',
      runs: Number(b.runs ?? extra.runs ?? 0),
      balls: Number(b.balls_faced ?? extra.balls_faced ?? 0),
      fours: Number(b.fours ?? extra.fours ?? 0),
      sixes: Number(b.sixes ?? extra.sixes ?? 0),
      strikeRate: Number(b.strike_rate ?? extra.strike_rate ?? 0),
      isStriker: b.live_current_name === 'striker',
      status: b.live_current_name || 'batting'
    };
  });

  const bowlers = centreBowling.map((bw) => {
    const extra = liveBowlStats.get(String(bw.player_id)) || {};
    return {
      id: String(bw.player_id || bw.known_as),
      name: bw.known_as || bw.popular_name || 'Bowler',
      overs: String(bw.overs ?? extra.overs ?? '0.0'),
      maidens: Number(bw.maidens ?? extra.maidens ?? 0),
      runs: Number(bw.conceded ?? extra.conceded ?? 0),
      wickets: Number(bw.wickets ?? extra.wickets ?? 0),
      economy: Number(bw.economy_rate ?? extra.economy_rate ?? 0),
      isCurrent: bw.live_current_name === 'current bowler',
      status: bw.live_current_name || 'bowling'
    };
  });

  const rawRecentOvers = Array.isArray(raw.live?.recent_overs) ? raw.live.recent_overs : [];
  const recentOvers = rawRecentOvers
    .filter((ov) => Array.isArray(ov) && ov.length > 0)
    .map((ov) => ({
      over: Number(ov[0]?.over_number || 0),
      balls: ov.map(normalizeRecentBallChip)
    }));

  const currentOverBalls = recentOvers.length > 0 ? recentOvers[recentOvers.length - 1].balls : [];

  // Flatten live ball-by-ball commentary
  const commentary = [];
  for (const ovBlock of Array.isArray(raw.comms) ? raw.comms : []) {
    for (const ball of Array.isArray(ovBlock.ball) ? ovBlock.ball : []) {
      const event = stripHtml(ball.event);
      const players = stripHtml(ball.players);
      const text = stripHtml(ball.text);
      const dismissal = stripHtml(ball.dismissal);
      const preText = stripHtml(ball.pre_text);
      const oversActual = String(ball.overs_actual || '');
      if (!event && !players && !text && !dismissal) continue;
      commentary.push({
        id: String(ball.comms_id || `${ball.innings_number}-${ball.overs_unique || oversActual}-${commentary.length}`),
        innings: Number(ball.innings_number || 1),
        over: Number(ball.over_number || ovBlock.over_number || 0),
        oversActual,
        players,
        event,
        dismissal,
        text,
        preText,
        speedKph: ball.speed_kph ? String(ball.speed_kph) : '',
        isWicket: Boolean(dismissal) || /\bOUT\b/i.test(event),
        isSix: /\bSIX\b|\b6 runs\b/i.test(event),
        isFour: /\bFOUR\b|\b4 runs\b/i.test(event)
      });
    }
  }

  const team1 = teams[0]
    ? { name: teams[0].team_name, short: teams[0].team_abbreviation || teams[0].team_name.slice(0, 3).toUpperCase() }
    : { name: 'Team 1', short: 'T1' };
  const team2 = teams[1]
    ? { name: teams[1].team_name, short: teams[1].team_abbreviation || teams[1].team_name.slice(0, 3).toUpperCase() }
    : { name: 'Team 2', short: 'T2' };

  const activeScore = liveInn
    ? {
        battingTeam: activeBatTeam?.name || activeBatTeam?.team_name || team1.name,
        battingShort: activeBatTeam?.short || activeBatTeam?.team_abbreviation || team1.short,
        bowlingTeam: activeBowlTeam?.name || activeBowlTeam?.team_name || team2.name,
        bowlingShort: activeBowlTeam?.short || activeBowlTeam?.team_abbreviation || team2.short,
        inningsNumber: Number(liveInn.innings_number || 1),
        runs: Number(liveInn.runs ?? 0),
        wickets: Number(liveInn.wickets ?? 0),
        overs: String(liveInn.overs ?? '0.0'),
        overLimit: liveInn.over_limit ? String(liveInn.over_limit).replace(/\.0$/, '') : null,
        runRate: Number(liveInn.run_rate ?? 0),
        requiredRunRate: liveInn.required_run_rate !== null && liveInn.required_run_rate !== undefined ? Number(liveInn.required_run_rate) : null,
        target: Number(liveInn.target || 0) > 0 ? Number(liveInn.target) : null,
        remainingBalls: liveInn.remaining_balls !== undefined && liveInn.remaining_balls !== null ? Number(liveInn.remaining_balls) : null,
        striker: batters.find((b) => b.isStriker) || batters[0] || null,
        nonStriker: batters.find((b) => !b.isStriker) || batters[1] || null,
        currentBowler: bowlers.find((bw) => bw.isCurrent) || bowlers[bowlers.length - 1] || null,
        currentOverBalls
      }
    : null;

  const statusText = stripHtml(raw.live?.status || raw.match?.match_status || '');
  const state =
    /won by|tied|no result|abandoned|drawn/i.test(statusText)
      ? 'result'
      : activeScore
      ? 'live'
      : 'upcoming';

  return {
    matchId: String(matchId),
    title: raw.description || `${team1.name} vs ${team2.name}`,
    seriesName: raw.match?.series_name || 'International / Live Cricket',
    venue: raw.match?.ground_name || '',
    format: raw.match?.international_valid === '1' ? (raw.match?.match_class || 'INTL') : (raw.match?.match_class || 'Live'),
    status: statusText || 'Live update',
    state,
    team1,
    team2,
    activeInnings: activeScore,
    innings: parsedInnings,
    batters,
    bowlers,
    recentOvers,
    commentary: commentary.slice(0, 40),
    cricinfoUrl: `https://www.espncricinfo.com/ci/engine/match/${matchId}.html`,
    source: 'espncricinfo_live_json',
    updatedAt: new Date().toISOString()
  };
}

export function buildRealMatchFacts(detail) {
  const a = detail.activeInnings;
  return {
    title: detail.title,
    venue: detail.venue,
    status: detail.status,
    state: detail.state,
    battingTeam: a?.battingTeam || detail.team1.name,
    bowlingTeam: a?.bowlingTeam || detail.team2.name,
    runs: a?.runs ?? 0,
    wickets: a?.wickets ?? 0,
    overs: a?.overs ?? '0.0',
    runRate: a?.runRate ?? 0,
    requiredRunRate: a?.requiredRunRate ?? null,
    target: a?.target ?? null,
    remainingBalls: a?.remainingBalls ?? null,
    innings: detail.innings,
    batters: detail.batters,
    bowlers: detail.bowlers,
    latestBall: detail.commentary?.[0] || null
  };
}

export function answerRealMatchQuestion(question, detail) {
  const q = String(question || '').trim().toLowerCase();
  if (!q) {
    return { answer: 'Ask about the live score, batters, bowlers, run rate, target, or latest ball.', refused: false };
  }

  if (/\bweather\b|\bsalary\b|\bnet worth\b|\bwho will win\b|\bbetting\b|\bcapital of\b|\bticket price\b/.test(q)) {
    return {
      answer: "I can't answer that from the live match feed. I only have real-time scorecard and commentary data from this match.",
      refused: true
    };
  }

  const a = detail.activeInnings;
  if (!a) {
    return { answer: `${detail.title}: ${detail.status}. No live innings scorecard has started yet.`, refused: false };
  }

  // Player lookup
  const batter = detail.batters.find((b) => {
    const parts = b.name.toLowerCase().split(' ');
    return q.includes(b.name.toLowerCase()) || (parts[parts.length - 1]?.length >= 4 && q.includes(parts[parts.length - 1]));
  });
  const bowler = detail.bowlers.find((bw) => {
    const parts = bw.name.toLowerCase().split(' ');
    return q.includes(bw.name.toLowerCase()) || (parts[parts.length - 1]?.length >= 4 && q.includes(parts[parts.length - 1]));
  });
  if (batter || bowler) {
    const parts = [];
    if (batter) {
      parts.push(
        `${batter.name} is on ${batter.runs} off ${batter.balls} balls (${batter.fours} fours, ${batter.sixes} sixes, SR ${batter.strikeRate}${batter.isStriker ? ', on strike' : ''}).`
      );
    }
    if (bowler) {
      parts.push(
        `${bowler.name} has figures of ${bowler.wickets}/${bowler.runs} in ${bowler.overs} overs (economy ${bowler.economy}).`
      );
    }
    return { answer: parts.join(' '), refused: false };
  }

  if (/who is bat|on strike|crease|batter|batsman|top scor/.test(q)) {
    if (detail.batters.length === 0) {
      return { answer: `Current batters are not listed yet. Score is ${a.battingTeam} ${a.runs}/${a.wickets} (${a.overs} ov).`, refused: false };
    }
    const list = detail.batters
      .map((b) => `${b.name}${b.isStriker ? '*' : ''} ${b.runs} (${b.balls}, 4s:${b.fours}, 6s:${b.sixes}, SR:${b.strikeRate})`)
      .join(' and ');
    return { answer: `At the crease for ${a.battingTeam}: ${list}.`, refused: false };
  }

  if (/who is bowl|bowler|wicket|economy/.test(q)) {
    if (detail.bowlers.length === 0) {
      return { answer: 'Current bowling figures are not reported yet.', refused: false };
    }
    const list = detail.bowlers
      .map((bw) => `${bw.name} ${bw.wickets}/${bw.runs} (${bw.overs} ov, econ ${bw.economy})`)
      .join(' · ');
    return { answer: `Current bowling attack for ${a.bowlingTeam}: ${list}.`, refused: false };
  }

  if (/run rate|crr|rrr/.test(q)) {
    const rrr = a.requiredRunRate !== null ? ` Required run rate: ${a.requiredRunRate}.` : '';
    return { answer: `${a.battingTeam} current run rate is ${a.runRate} (${a.runs}/${a.wickets} in ${a.overs} overs).${rrr}`, refused: false };
  }

  if (/target|need|chase|remain/.test(q)) {
    if (a.target) {
      return {
        answer: `Target is ${a.target}. ${a.battingTeam} are ${a.runs}/${a.wickets} (${a.overs} ov) with ${a.remainingBalls ?? 'unknown'} balls remaining.`,
        refused: false
      };
    }
    return { answer: `No target set yet — ${a.battingTeam} are batting first on ${a.runs}/${a.wickets} (${a.overs} ov).`, refused: false };
  }

  if (/last ball|latest|commentary|happened/.test(q)) {
    const last = detail.commentary?.[0];
    if (!last) return { answer: 'No ball-by-ball commentary available yet.', refused: false };
    return {
      answer: `${last.oversActual} ${last.players} — ${last.event}${last.text ? `: ${last.text}` : ''}`,
      refused: false
    };
  }

  if (/score|status|summary|match|overs|toss/.test(q)) {
    const allInn = detail.innings.map((i) => `${i.battingShort} ${i.runs}/${i.wickets} (${i.overs} ov)`).join(' · ');
    return {
      answer: `${detail.title}. ${allInn || `${a.battingTeam} ${a.runs}/${a.wickets} (${a.overs} ov)`}. Run rate: ${a.runRate}. ${detail.status}.`,
      refused: false
    };
  }

  return {
    answer: `Live score: ${a.battingTeam} ${a.runs}/${a.wickets} (${a.overs} ov, RR ${a.runRate}). ${detail.status}. Ask about current batters, bowlers, run rate, target, or the last ball.`,
    refused: false
  };
}

export function createWorldMatchesService() {
  let listCache = null;
  let listFetchedAt = 0;
  const detailCache = new Map(); // matchId -> { data, fetchedAt }

  async function fetchRssLive() {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    try {
      const res = await fetch(CRICINFO_RSS_URL, {
        signal: controller.signal,
        headers: { 'User-Agent': USER_AGENT }
      });
      if (!res.ok) throw new Error(`RSS HTTP ${res.status}`);
      const xml = await res.text();
      return parseCricinfoRss(xml);
    } finally {
      clearTimeout(timer);
    }
  }

  async function getWorldMatches({ forceRefresh = false } = {}) {
    const now = Date.now();
    if (!forceRefresh && listCache && now - listFetchedAt < LIST_CACHE_TTL_MS) {
      return listCache;
    }

    if (config.worldFeedEnabled === false) {
      return { matches: [], source: 'disabled', liveConnected: false, fetchedAt: new Date().toISOString() };
    }

    try {
      const matches = await fetchRssLive();
      listCache = {
        matches,
        source: 'espncricinfo_rss',
        liveConnected: true,
        fetchedAt: new Date().toISOString()
      };
      listFetchedAt = now;
      return listCache;
    } catch (err) {
      // Return previous REAL cached data if temporarily failed — never fake static fixtures!
      if (listCache) {
        return { ...listCache, stale: true, error: err.message };
      }
      return {
        matches: [],
        source: 'unavailable',
        liveConnected: false,
        fetchedAt: new Date().toISOString(),
        error: `Could not reach live ESPNcricinfo feed: ${err.message}`
      };
    }
  }

  async function getMatchDetail(matchId, { forceRefresh = false } = {}) {
    const id = String(matchId || '').replace(/[^0-9]/g, '');
    if (!id) throw new Error('Invalid Cricinfo match ID');

    const now = Date.now();
    const cached = detailCache.get(id);
    if (!forceRefresh && cached && now - cached.fetchedAt < DETAIL_CACHE_TTL_MS) {
      return cached.data;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    try {
      const res = await fetch(MATCH_JSON_URL(id), {
        signal: controller.signal,
        headers: { 'User-Agent': USER_AGENT }
      });
      if (!res.ok) throw new Error(`Upstream match JSON HTTP ${res.status}`);
      const raw = await res.json();
      const parsed = parseCricinfoMatchJson(id, raw);
      detailCache.set(id, { data: parsed, fetchedAt: now });
      return parsed;
    } finally {
      clearTimeout(timer);
    }
  }

  return { getWorldMatches, getMatchDetail };
}
