import { config } from './config.js';

const CRICINFO_RSS_URL = 'https://static.cricinfo.com/rss/livescores.xml';
const CRICBUZZ_LIVE_SCORES_URL = 'https://www.cricbuzz.com/cricket-match/live-scores';
const ESPN_SCOREPANEL_URL = 'https://site.api.espn.com/apis/site/v2/sports/cricket/scorepanel';
const PREDICTION_CACHE_TTL_MS = 45_000;
const CRICBUZZ_DIR_TTL_MS = 45_000;

function normalizeTeamToken(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/\bwomen\b/g, 'w')
    .replace(/\bsouth africa\b/g, 'rsa')
    .replace(/\bnew zealand\b/g, 'nz')
    .replace(/\bindia\b/g, 'ind')
    .replace(/\baustralia\b/g, 'aus')
    .replace(/\bengland\b/g, 'eng')
    .replace(/\bsri lanka\b/g, 'sl')
    .replace(/\bpakistan\b/g, 'pak')
    .replace(/\bbangladesh\b/g, 'ban')
    .replace(/\bwest indies\b/g, 'wi')
    .replace(/[^a-z0-9]/g, '');
}

function teamMatchesCandidate(teamObj, cbTeam) {
  if (!teamObj || !cbTeam) return false;
  const targets = [teamObj.name, teamObj.short].map(normalizeTeamToken).filter(Boolean);
  const candidates = [cbTeam.name, cbTeam.shortName].map(normalizeTeamToken).filter(Boolean);
  for (const t of targets) {
    for (const c of candidates) {
      if (t === c || (t.length >= 3 && c.includes(t)) || (c.length >= 3 && t.includes(c))) {
        return true;
      }
    }
  }
  return false;
}

export function extractCricbuzzWinProbability(html, team1, team2, matchId, sourceUrl = '') {
  if (!html || typeof html !== 'string') return null;
  const unescaped = html.replace(/\\"/g, '"');
  const idx = unescaped.indexOf('"winProbability":{');
  if (idx === -1) return null;

  const snippet = unescaped.slice(idx + '"winProbability":'.length, idx + 700);
  const endIdx = snippet.indexOf('}}');
  if (endIdx === -1) return null;
  let parsed = null;
  try {
    parsed = JSON.parse(snippet.slice(0, endIdx + 2));
  } catch {
    return null;
  }

  const cb1 = parsed?.team1;
  const cb2 = parsed?.team2;
  if (!cb1 || !cb2) return null;
  const pct1 = Number(cb1.percent);
  const pct2 = Number(cb2.percent);
  if (!Number.isFinite(pct1) || !Number.isFinite(pct2)) return null;

  const swapOrder = teamMatchesCandidate(team1, cb2) && teamMatchesCandidate(team2, cb1);
  const t1Pct = swapOrder ? pct2 : pct1;
  const t2Pct = swapOrder ? pct1 : pct2;
  const drawPct = Number.isFinite(Number(parsed?.drawTiePercent)) ? Number(parsed.drawTiePercent) : 0;

  const t1Name = team1?.name || (swapOrder ? cb2.name : cb1.name) || 'Team 1';
  const t1Short = team1?.short || (swapOrder ? cb2.shortName : cb1.shortName) || 'T1';
  const t2Name = team2?.name || (swapOrder ? cb1.name : cb2.name) || 'Team 2';
  const t2Short = team2?.short || (swapOrder ? cb1.shortName : cb2.shortName) || 'T2';

  let favoriteTeam = 'Even';
  if (t1Pct > t2Pct && t1Pct >= drawPct) favoriteTeam = t1Short;
  else if (t2Pct > t1Pct && t2Pct >= drawPct) favoriteTeam = t2Short;
  else if (drawPct > t1Pct && drawPct > t2Pct) favoriteTeam = 'Draw';

  return {
    available: true,
    matchId: String(matchId),
    team1Name: t1Name,
    team1Short: t1Short,
    team1Pct: Math.round(t1Pct),
    team2Name: t2Name,
    team2Short: t2Short,
    team2Pct: Math.round(t2Pct),
    drawPct: Math.round(drawPct),
    favoriteTeam,
    source: 'Cricbuzz Live Predictor',
    sourceUrl: sourceUrl || CRICBUZZ_LIVE_SCORES_URL,
    updatedAt: new Date().toISOString()
  };
}

export function extractEspnPrediction(summaryJson, team1, team2, matchId) {
  const predictor = summaryJson?.predictor;
  if (predictor && (Number.isFinite(Number(predictor.homeTeam?.gameProjection)) || Number.isFinite(Number(predictor.awayTeam?.gameProjection)))) {
    const homePct = Math.round(Number(predictor.homeTeam?.gameProjection || 50));
    const awayPct = Math.round(Number(predictor.awayTeam?.gameProjection || 100 - homePct));
    const favoriteTeam = homePct >= awayPct ? (team1?.short || 'T1') : (team2?.short || 'T2');
    return {
      available: true,
      matchId: String(matchId),
      team1Name: team1?.name || 'Team 1',
      team1Short: team1?.short || 'T1',
      team1Pct: homePct,
      team2Name: team2?.name || 'Team 2',
      team2Short: team2?.short || 'T2',
      team2Pct: awayPct,
      drawPct: Math.max(0, 100 - homePct - awayPct),
      favoriteTeam,
      source: 'ESPN Match Predictor',
      sourceUrl: '',
      updatedAt: new Date().toISOString()
    };
  }
  return null;
}
const ESPN_SUMMARY_URL = (seriesId, matchId) =>
  `https://site.api.espn.com/apis/site/v2/sports/cricket/${encodeURIComponent(seriesId)}/summary?event=${encodeURIComponent(matchId)}`;
const ESPN_PLAYBYPLAY_URL = (seriesId, matchId, page = 1) =>
  `https://site.api.espn.com/apis/site/v2/sports/cricket/${encodeURIComponent(seriesId)}/playbyplay?event=${encodeURIComponent(matchId)}&page=${page}`;
const ESPN_LEAGUE_LOGO = (id) => (id ? `https://a.espncdn.com/i/leaguelogos/cricket/500/${encodeURIComponent(id)}.png` : '');
const MATCH_JSON_URL = (id) => `https://www.espncricinfo.com/ci/engine/match/${encodeURIComponent(id)}.json`;
const HSCICDN_LOGO = (logoPath) =>
  logoPath && /^\/db\//i.test(logoPath)
    ? `https://img1.hscicdn.com/image/upload/f_auto,t_ds_square_w_160,q_80/lsci${logoPath}`
    : logoPath && /^https?:\/\//i.test(logoPath)
    ? logoPath
    : '';
const LIST_CACHE_TTL_MS = 10_000;
const DETAIL_CACHE_TTL_MS = 2_000;
const SERIES_LOGO_TTL_MS = 6 * 60 * 60 * 1000;
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

// Dynamic runtime caches harvested straight from live ESPN/ESPNcricinfo feeds
const teamLogoCache = new Map();
const seriesNameCache = new Map();
const seriesIdCache = new Map();
const seriesLogoCache = new Map(); // seriesId -> { url, checkedAt }

function rememberSeriesName(matchId, seriesName, seriesId = '') {
  if (matchId && seriesName) seriesNameCache.set(String(matchId), String(seriesName).trim());
  if (matchId && seriesId) seriesIdCache.set(String(matchId), String(seriesId).trim());
}

function lookupSeriesName(matchId) {
  return matchId ? seriesNameCache.get(String(matchId)) || '' : '';
}

function lookupSeriesId(matchId) {
  return matchId ? seriesIdCache.get(String(matchId)) || '' : '';
}

async function resolveSeriesLogos(seriesIds = []) {
  const now = Date.now();
  const unique = [...new Set(seriesIds.map((id) => String(id || '').trim()).filter((id) => /^\d+$/.test(id)))];
  const pending = unique.filter((id) => {
    const entry = seriesLogoCache.get(id);
    return !entry || now - entry.checkedAt > SERIES_LOGO_TTL_MS;
  });

  if (pending.length > 0) {
    await Promise.allSettled(
      pending.map(async (id) => {
        const url = ESPN_LEAGUE_LOGO(id);
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 2500);
        try {
          const res = await fetch(url, { method: 'HEAD', signal: controller.signal, headers: { 'User-Agent': USER_AGENT } });
          seriesLogoCache.set(id, { url: res.ok ? url : '', checkedAt: now });
        } catch {
          seriesLogoCache.set(id, { url: '', checkedAt: now });
        } finally {
          clearTimeout(timer);
        }
      })
    );
  }

  return unique.reduce((acc, id) => {
    acc[id] = seriesLogoCache.get(id)?.url || '';
    return acc;
  }, {});
}

function rememberTeamLogo(name, short, logoUrl) {
  if (!logoUrl) return;
  if (name) teamLogoCache.set(String(name).trim().toLowerCase(), logoUrl);
  if (short) teamLogoCache.set(String(short).trim().toLowerCase(), logoUrl);
}

function lookupTeamLogo(name, short) {
  const n = String(name || '').trim().toLowerCase();
  const s = String(short || '').trim().toLowerCase();
  if (n && teamLogoCache.has(n)) return teamLogoCache.get(n);
  if (s && teamLogoCache.has(s)) return teamLogoCache.get(s);
  return '';
}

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
  'sixers',
  'scorchers',
  'stars',
  'thunder',
  'heat',
  'strikers'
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

function inferSeriesFromTitle(title) {
  const t = String(title || '').toLowerCase();
  if (/india\s.*sri lanka|sri lanka\s.*india/.test(t)) return 'Sri Lanka tour of India';
  if (/india\s.*australia|australia\s.*india/.test(t)) return 'India vs Australia';
  if (/new zealand\s.*australia|australia\s.*new zealand/.test(t)) return 'New Zealand tour of Australia';
  if (/england\s.*south africa|south africa\s.*england/.test(t)) return 'England tour of South Africa';
  if (/renegades|hurricanes|sixers|heat|scorchers|stars|thunder|strikers/.test(t)) return 'Big Bash League';
  if (/singams|majhi mumbai|falcon risers|ahmedabad lions|srinagar ke veer|tiigers|bengaluru strikers|kolkata/.test(t)) {
    return 'Indian Street Premier League';
  }
  const sides = String(title || '').split(/\s+v(?:s)?\.?\s+/i);
  if (sides.length >= 2) {
    const a = parseTeamSide(sides[0]).name;
    const b = parseTeamSide(sides[1]).name;
    if (a && b && a !== 'Team' && b !== 'Team') return `${a} vs ${b}`;
  }
  return 'Live Cricket';
}

function parseBallEventFromText(text) {
  const s = String(text || '').trim();
  if (!s) return null;
  if (/\bwicket\b|\bout\b|\bbowled\b|\bcaught\b|\blbw\b|\brun out\b|\bstumped\b/i.test(s)) {
    return { label: 'W', text: 'Wicket', kind: 'wicket' };
  }
  if (/\bsix\b|\b6 runs?\b/i.test(s)) return { label: '6', text: 'Six', kind: 'six' };
  if (/\bfour\b|\b4 runs?\b/i.test(s)) return { label: '4', text: 'Four', kind: 'four' };
  if (/\bno[\s-]?ball\b/i.test(s)) return { label: 'NB', text: 'No ball', kind: 'noball' };
  if (/\bwide\b/i.test(s)) return { label: 'WD', text: 'Wide', kind: 'wide' };
  if (/\bleg[\s-]?bye\b/i.test(s)) return { label: 'LB', text: 'Leg bye', kind: 'legbye' };
  if (/\bbyes?\b/i.test(s)) return { label: 'B', text: 'Bye', kind: 'bye' };
  return null;
}

export function deriveLatestBall({ recentOvers = [], commentary = [] } = {}) {
  for (let i = recentOvers.length - 1; i >= 0; i -= 1) {
    const balls = recentOvers[i]?.balls;
    if (Array.isArray(balls) && balls.length > 0) {
      const b = balls[balls.length - 1];
      const lbl = String(b.label || '').trim();
      const upper = lbl.toUpperCase();
      if (b.isWicket || upper === 'W') return { label: 'W', text: 'Wicket', kind: 'wicket', over: b.over, ballNum: b.ballNum };
      if (b.isSix || upper === '6') return { label: '6', text: 'Six', kind: 'six', over: b.over, ballNum: b.ballNum };
      if (b.isFour || upper === '4') return { label: '4', text: 'Four', kind: 'four', over: b.over, ballNum: b.ballNum };
      if (b.isNoBall || /NB$/i.test(upper)) return { label: upper || 'NB', text: 'No ball', kind: 'noball', over: b.over, ballNum: b.ballNum };
      if (b.isWide || /WD$/i.test(upper)) return { label: upper || 'WD', text: 'Wide', kind: 'wide', over: b.over, ballNum: b.ballNum };
      if (b.isLegBye || /LB$/i.test(upper)) return { label: upper || 'LB', text: 'Leg bye', kind: 'legbye', over: b.over, ballNum: b.ballNum };
      if (b.isBye || /^\d*B$/i.test(upper)) return { label: upper || 'B', text: 'Bye', kind: 'bye', over: b.over, ballNum: b.ballNum };
      if (lbl === '•' || lbl === '0' || lbl === '') return { label: '•', text: 'Dot', kind: 'dot', over: b.over, ballNum: b.ballNum };
      return { label: lbl, text: `${lbl} run${lbl === '1' ? '' : 's'}`, kind: 'run', over: b.over, ballNum: b.ballNum };
    }
  }
  const c = commentary?.[0];
  if (c) {
    if (c.isWicket) return { label: 'W', text: 'Wicket', kind: 'wicket', over: c.over };
    if (c.isSix) return { label: '6', text: 'Six', kind: 'six', over: c.over };
    if (c.isFour) return { label: '4', text: 'Four', kind: 'four', over: c.over };
    const evText = String(c.event || '').trim();
    const parsed = parseBallEventFromText(evText);
    if (parsed) return { ...parsed, over: c.over };
    const numMatch = evText.match(/^(\d+)\s*run/i);
    if (numMatch) {
      return { label: numMatch[1], text: evText, kind: numMatch[1] === '0' ? 'dot' : 'run', over: c.over };
    }
    if (/no run/i.test(evText)) return { label: '•', text: 'Dot', kind: 'dot', over: c.over };
  }
  return null;
}

export function parseEspnScorepanel(json) {
  const groups = Array.isArray(json?.scores) ? json.scores : [];
  const items = [];

  for (const group of groups) {
    const league = group?.leagues?.[0] || {};
    const leagueName = String(league.name || '').trim();
    const leagueAbbr = String(league.abbreviation || '').trim();
    const leagueId = String(league.id || '');
    const events = Array.isArray(group?.events) ? group.events : [];

    for (const ev of events) {
      const comp = ev?.competitions?.[0];
      if (!comp) continue;

      const matchId = String(ev.id || comp.id || '');
      if (!matchId) continue;

      const competitors = Array.isArray(comp.competitors) ? comp.competitors : [];
      const ordered = [...competitors].sort((a, b) => Number(a.order || 0) - Number(b.order || 0));
      const c1 = ordered[0] || {};
      const c2 = ordered[1] || {};

      const mapComp = (c) => {
        const team = c.team || {};
        const name = String(team.displayName || team.name || 'Team').trim();
        const short = String(team.abbreviation || team.shortDisplayName || name.slice(0, 3)).toUpperCase();
        const logoUrl = String(team.logo || '').trim() || lookupTeamLogo(name, short);
        rememberTeamLogo(name, short, logoUrl);

        const lines = Array.isArray(c.linescores) ? c.linescores : [];
        const currentLine = lines.find((l) => l.isCurrent === 1) || lines[lines.length - 1] || null;
        const isBatting = Boolean(lines.some((l) => l.isBatting));
        const rawScore = String(c.score || '').trim();
        const scoreMatch = rawScore.match(/(\d+\/\d+|\b\d+)/);
        const oversMatch = rawScore.match(/\(([^)]+)\)/);
        const runs = currentLine?.runs !== undefined ? Number(currentLine.runs) : scoreMatch ? Number(scoreMatch[1].split('/')[0]) : null;
        const wickets =
          currentLine?.wickets !== undefined
            ? Number(currentLine.wickets)
            : scoreMatch && scoreMatch[1].includes('/')
            ? Number(scoreMatch[1].split('/')[1])
            : null;
        const score = scoreMatch ? scoreMatch[1].replace('/', '-') : '';
        const overs = oversMatch
          ? oversMatch[1].replace(/\s*ov$/i, '').trim()
          : currentLine?.overs !== undefined && Number(currentLine.overs) > 0 && score
          ? String(currentLine.overs)
          : '';
        const hasScore = Boolean(score);

        return { name, short, logoUrl, score, overs, runs, wickets, hasScore, isBatting, winner: c.winner === 'true' || c.winner === true };
      };

      const t1 = mapComp(c1);
      const t2 = mapComp(c2);

      const statusObj = comp.status || {};
      const typeState = String(statusObj.type?.state || '').toLowerCase();
      const state = typeState === 'in' ? 'live' : typeState === 'post' ? 'result' : 'upcoming';
      const statusDetail = String(statusObj.summary || statusObj.type?.description || statusObj.type?.detail || '').trim();
      const statusTag = String(statusObj.type?.description || '').trim();
      const status =
        state === 'live' && statusTag && statusDetail && statusTag.toLowerCase() !== statusDetail.toLowerCase() && statusTag.toLowerCase() !== 'live'
          ? `${statusTag} — ${statusDetail}`
          : statusDetail || statusTag || (state === 'live' ? 'Live in progress' : state === 'result' ? 'Match ended' : 'Upcoming');

      const series = leagueName || inferSeriesFromTitle(`${t1.name} v ${t2.name}`);
      rememberSeriesName(matchId, series, leagueId);

      const eventType = String(comp.class?.eventType || '').toUpperCase();
      const format =
        eventType === 'TEST'
          ? 'Test'
          : eventType === 'ODI'
          ? 'ODI'
          : eventType === 'T20I'
          ? 'T20I'
          : eventType === 'T20'
          ? 'T20'
          : eventType === 'T10'
          ? 'T10'
          : eventType || 'Live';

      const matchLabel = String(comp.description || '').trim();
      const venue = String(comp.venue?.fullName || '').trim();
      const lastPlayText = String(comp.situation?.lastPlay?.text || '').trim();
      const latestBall = parseBallEventFromText(lastPlayText) || (state === 'live' ? parseBallEventFromText(statusDetail) : null);
      const titleScore = (t) => `${t.name}${t.score ? ` ${t.score.replace('-', '/')}` : ''}${t.isBatting && state === 'live' ? ' *' : ''}`;
      const title = `${titleScore(t1)} v ${titleScore(t2)}`;
      const espnLink = ev?.links?.find((l) => Array.isArray(l.rel) && l.rel.includes('summary'))?.href || league?.links?.href || '';

      items.push({
        id: matchId,
        title,
        series,
        seriesId: leagueId,
        seriesAbbr: leagueAbbr,
        seriesLogoUrl: seriesLogoCache.get(leagueId)?.url || '',
        seriesFallbackLogos: [t1.logoUrl, t2.logoUrl].filter(Boolean),
        matchLabel,
        venue,
        status,
        state,
        format,
        latestBall,
        teams: [t1.short, t2.short],
        teamInfo: [
          { name: t1.name, short: t1.short, logoUrl: t1.logoUrl, score: t1.score, overs: t1.overs, isBatting: t1.isBatting },
          { name: t2.name, short: t2.short, logoUrl: t2.logoUrl, score: t2.score, overs: t2.overs, isBatting: t2.isBatting }
        ],
        url: espnLink || `https://www.espncricinfo.com/ci/engine/match/${matchId}.html`,
        updatedAt: ev.date || new Date().toISOString(),
        source: 'espn_scorepanel',
        _priority: scorePriority(`${series} ${t1.name} ${t2.name}${state === 'live' ? ' *' : ''}`) + (state === 'live' ? 20 : state === 'upcoming' ? 4 : 0)
      });
    }
  }

  return items
    .sort((a, b) => b._priority - a._priority)
    .map(({ _priority, ...rest }) => rest);
}

function parseTeamSide(raw) {
  const clean = String(raw || '').trim();
  const isBatting = clean.includes('*');
  const scoreMatch = clean.match(/(\d+)\/(\d+)|(\d+)(?=\s*\*)/);
  let runs = null;
  let wickets = null;
  let hasScore = false;
  if (scoreMatch) {
    hasScore = true;
    if (scoreMatch[1] !== undefined) {
      runs = Number(scoreMatch[1]);
      wickets = Number(scoreMatch[2]);
    } else if (scoreMatch[3] !== undefined) {
      runs = Number(scoreMatch[3]);
      wickets = 0;
    }
  }
  const name = clean
    .replace(/\d+\/\d+/g, '')
    .replace(/\b\d+\s*\*/g, '')
    .replace(/\*/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const words = name.replace(/[^a-zA-Z\s]/g, '').split(/\s+/).filter(Boolean);
  const short =
    words.length === 0
      ? 'TM'
      : words.length === 1
      ? words[0].slice(0, 3).toUpperCase()
      : words
          .slice(0, 3)
          .map((w) => w[0])
          .join('')
          .toUpperCase();

  return { name: name || 'Team', short, runs, wickets, hasScore, isBatting };
}

function extractTeamShorts(title) {
  const parts = String(title || '').split(/\s+v(?:s)?\.?\s+/i);
  if (parts.length < 2) return [];
  return [parseTeamSide(parts[0]).short, parseTeamSide(parts[1]).short];
}

function scorePriority(title) {
  const lower = title.toLowerCase();
  const isIntlPair =
    /\bindia\b/.test(lower) &&
    /(sri lanka|australia|england|pakistan|south africa|new zealand|west indies|bangladesh|afghanistan)/.test(lower);
  if (isIntlPair) return 100;
  let score = 0;
  for (let i = 0; i < PRIORITY_TEAMS.length; i += 1) {
    if (lower.includes(PRIORITY_TEAMS[i])) score += PRIORITY_TEAMS.length - i;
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
    const parts = title.split(/\s+v(?:s)?\.?\s+/i);
    const s1 = parseTeamSide(parts[0] || '');
    const s2 = parseTeamSide(parts[1] || '');
    const logo1 = lookupTeamLogo(s1.name, s1.short);
    const logo2 = lookupTeamLogo(s2.name, s2.short);
    items.push({
      id: cricinfoId,
      title,
      series: lookupSeriesName(cricinfoId) || inferSeriesFromTitle(title),
      status: description && description !== title ? description : title.includes('*') ? 'Live in progress' : 'Live score update',
      state: inferStateFromText(title, description),
      format: /test/i.test(title) ? 'Test' : /odi/i.test(title) ? 'ODI' : 'Live',
      teams: [s1.short, s2.short],
      teamInfo: [
        { name: s1.name, short: s1.short, logoUrl: logo1 },
        { name: s2.name, short: s2.short, logoUrl: logo2 }
      ],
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

export function buildRssFallbackDetail(item) {
  const parts = String(item.title || '').split(/\s+v(?:s)?\.?\s+/i);
  const t1Info = item.teamInfo?.[0];
  const t2Info = item.teamInfo?.[1];
  const t1 = t1Info
    ? {
        ...parseTeamSide(parts[0] || ''),
        name: t1Info.name || parseTeamSide(parts[0] || '').name,
        short: t1Info.short || parseTeamSide(parts[0] || '').short,
        logoUrl: t1Info.logoUrl || lookupTeamLogo(t1Info.name, t1Info.short),
        overs: t1Info.overs || '',
        isBatting: t1Info.isBatting ?? parseTeamSide(parts[0] || '').isBatting
      }
    : { ...parseTeamSide(parts[0] || ''), logoUrl: '', overs: '' };
  const t2 = t2Info
    ? {
        ...parseTeamSide(parts[1] || ''),
        name: t2Info.name || parseTeamSide(parts[1] || '').name,
        short: t2Info.short || parseTeamSide(parts[1] || '').short,
        logoUrl: t2Info.logoUrl || lookupTeamLogo(t2Info.name, t2Info.short),
        overs: t2Info.overs || '',
        isBatting: t2Info.isBatting ?? parseTeamSide(parts[1] || '').isBatting
      }
    : { ...parseTeamSide(parts[1] || ''), logoUrl: '', overs: '' };
  const activeSide = t1.isBatting ? t1 : t2.isBatting ? t2 : t1.hasScore ? t1 : t2.hasScore ? t2 : null;
  const bowlSide = activeSide === t1 ? t2 : t1;

  const innings = [];
  if (t1.hasScore) {
    innings.push({
      inningsNumber: 1,
      battingTeam: t1.name,
      battingShort: t1.short,
      runs: t1.runs,
      wickets: t1.wickets,
      overs: t1.overs || '',
      runRate: null,
      isCurrent: Boolean(t1.isBatting)
    });
  }
  if (t2.hasScore) {
    innings.push({
      inningsNumber: 2,
      battingTeam: t2.name,
      battingShort: t2.short,
      runs: t2.runs,
      wickets: t2.wickets,
      overs: t2.overs || '',
      runRate: null,
      isCurrent: Boolean(t2.isBatting)
    });
  }

  return {
    matchId: String(item.id),
    title: item.title,
    seriesName: lookupSeriesName(item.id) || item.series || inferSeriesFromTitle(item.title),
    venue: item.venue || '',
    format: item.format || 'Live',
    status: item.status || 'Live score updating',
    state: item.state || 'live',
    team1: { name: t1.name, short: t1.short, logoUrl: t1.logoUrl || lookupTeamLogo(t1.name, t1.short) },
    team2: { name: t2.name, short: t2.short, logoUrl: t2.logoUrl || lookupTeamLogo(t2.name, t2.short) },
    activeInnings: activeSide
      ? {
          battingTeam: activeSide.name,
          battingShort: activeSide.short,
          battingLogo: activeSide.logoUrl || lookupTeamLogo(activeSide.name, activeSide.short),
          bowlingTeam: bowlSide.name,
          bowlingShort: bowlSide.short,
          bowlingLogo: bowlSide.logoUrl || lookupTeamLogo(bowlSide.name, bowlSide.short),
          inningsNumber: activeSide === t1 ? 1 : 2,
          runs: activeSide.runs ?? 0,
          wickets: activeSide.wickets ?? 0,
          overs: activeSide.overs || '',
          overLimit: null,
          runRate: null,
          requiredRunRate: null,
          target: null,
          remainingBalls: null,
          striker: null,
          nonStriker: null,
          currentBowler: null,
          currentOverBalls: []
        }
      : null,
    innings,
    batters: [],
    bowlers: [],
    recentOvers: [],
    latestBall: item.latestBall || null,
    matchInfo: {
      matchLabel: item.matchLabel || '',
      seriesName: lookupSeriesName(item.id) || item.series || inferSeriesFromTitle(item.title),
      format: item.format || 'Live',
      venue: item.venue || '',
      city: '',
      country: '',
      dateText: item.updatedAt || '',
      toss: '',
      pitchCondition: '',
      weather: '',
      umpires: [],
      playingXI: [],
      headToHead: []
    },
    scorecard: [],
    commentary: [
      {
        id: `rss-summary-${item.id}`,
        innings: activeSide === t2 ? 2 : 1,
        over: 0,
        oversActual: 'LIVE',
        players: `${t1.name} vs ${t2.name}`,
        event: item.state === 'live' ? 'Live score update' : item.status,
        dismissal: '',
        text: item.title,
        isWicket: false,
        isSix: false,
        isFour: false
      }
    ],
    cricinfoUrl: item.url || `https://www.espncricinfo.com/ci/engine/match/${item.id}.html`,
    source: 'espncricinfo_rss_summary',
    limitedDetails: true,
    updatedAt: new Date().toISOString()
  };
}

function normalizeRecentBallChip(rawBall) {
  const extras = String(rawBall.extras || '').trim().toLowerCase();
  const val = stripHtml(String(rawBall.ball ?? ''));
  const isDot = val === '•' || val === '' || val === '0';
  const isWicket = /w/i.test(extras) && extras !== 'wd';
  const isWide = extras === 'wd';
  const isNoBall = extras === 'nb';
  const isLegBye = extras === 'lb';
  const isBye = extras === 'b';
  const label = isWicket
    ? 'W'
    : isWide
    ? (val && !isDot && val !== '1' ? `${val}wd` : 'WD')
    : isNoBall
    ? (val && !isDot ? `${val}nb` : 'NB')
    : isLegBye
    ? `${val || 1}lb`
    : isBye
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
    isWide,
    isNoBall,
    isLegBye,
    isBye,
    countsAsLegal: !(isWide || isNoBall),
    isExtra: Boolean(extras && extras !== '' && !isWicket)
  };
}

export function parseCricinfoMatchJson(matchId, raw) {
  const teams = Array.isArray(raw.team) ? raw.team : [];
  const teamById = new Map(
    teams.map((t) => {
      const logoUrl = HSCICDN_LOGO(t.logo_image_path || t.logo_path || '');
      const name = t.team_name || t.team_short_name || 'Team';
      const short = t.team_abbreviation || name.slice(0, 3).toUpperCase();
      rememberTeamLogo(name, short, logoUrl);
      return [
        String(t.team_id),
        {
          id: String(t.team_id),
          name,
          short,
          logoUrl
        }
      ];
    })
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

  const activeBatTeam = liveInn ? teamById.get(String(liveInn.batting_team_id)) || teams[0] : teams[0];
  const activeBowlTeam = liveInn ? teamById.get(String(liveInn.bowling_team_id)) || teams[1] : teams[1];

  const playerNameById = new Map();
  for (const t of Array.isArray(raw.team) ? raw.team : []) {
    for (const p of Array.isArray(t?.player) ? t.player : []) {
      const pid = String(p?.player_id || '');
      const pname = p?.known_as || p?.card_short || p?.popular_name || p?.alpha_name || '';
      if (pid && pname) playerNameById.set(pid, pname);
    }
  }

  const centreBatting = Array.isArray(raw.centre?.batting) && raw.centre.batting.length > 0
    ? raw.centre.batting
    : Array.isArray(raw.live?.batting)
    ? raw.live.batting
    : [];
  const centreBowling = Array.isArray(raw.centre?.bowling) && raw.centre.bowling.length > 0
    ? raw.centre.bowling
    : Array.isArray(raw.live?.bowling)
    ? raw.live.bowling
    : [];

  const liveBatStats = new Map((Array.isArray(raw.live?.batting) ? raw.live.batting : []).map((b) => [String(b.player_id), b]));
  const liveBowlStats = new Map((Array.isArray(raw.live?.bowling) ? raw.live.bowling : []).map((b) => [String(b.player_id), b]));

  const batters = centreBatting.map((b) => {
    const extra = liveBatStats.get(String(b.player_id)) || {};
    return {
      id: String(b.player_id || b.known_as),
      name: b.known_as || b.popular_name || playerNameById.get(String(b.player_id || '')) || 'Batter',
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
      name: bw.known_as || bw.popular_name || playerNameById.get(String(bw.player_id || '')) || 'Bowler',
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
    .slice(-10)
    .map((ov) => ({
      over: Number(ov[0]?.over_number || 0),
      balls: ov.map(normalizeRecentBallChip)
    }));

  const currentOverBalls = recentOvers.length > 0 ? recentOvers[recentOvers.length - 1].balls : [];

  const commentary = [];
  for (const ovBlock of Array.isArray(raw.comms) ? raw.comms : []) {
    for (const ball of Array.isArray(ovBlock.ball) ? ovBlock.ball : []) {
      const event = stripHtml(ball.event);
      const players = stripHtml(ball.players);
      const text = stripHtml(ball.text);
      const dismissal = stripHtml(ball.dismissal);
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
        speedKph: ball.speed_kph ? String(ball.speed_kph) : '',
        isWicket: Boolean(dismissal) || /\bOUT\b/i.test(event),
        isSix: /\bSIX\b|\b6 runs\b/i.test(event),
        isFour: /\bFOUR\b|\b4 runs\b/i.test(event)
      });
    }
  }

  const team1 = teams[0]
    ? {
        name: teams[0].team_name,
        short: teams[0].team_abbreviation || teams[0].team_name.slice(0, 3).toUpperCase(),
        logoUrl: HSCICDN_LOGO(teams[0].logo_image_path || teams[0].logo_path || '')
      }
    : { name: 'Team 1', short: 'T1', logoUrl: '' };
  const team2 = teams[1]
    ? {
        name: teams[1].team_name,
        short: teams[1].team_abbreviation || teams[1].team_name.slice(0, 3).toUpperCase(),
        logoUrl: HSCICDN_LOGO(teams[1].logo_image_path || teams[1].logo_path || '')
      }
    : { name: 'Team 2', short: 'T2', logoUrl: '' };

  const activeScore = liveInn
    ? {
        battingTeam: activeBatTeam?.name || activeBatTeam?.team_name || team1.name,
        battingShort: activeBatTeam?.short || activeBatTeam?.team_abbreviation || team1.short,
        battingLogo: activeBatTeam?.logoUrl || HSCICDN_LOGO(activeBatTeam?.logo_image_path || ''),
        bowlingTeam: activeBowlTeam?.name || activeBowlTeam?.team_name || team2.name,
        bowlingShort: activeBowlTeam?.short || activeBowlTeam?.team_abbreviation || team2.short,
        bowlingLogo: activeBowlTeam?.logoUrl || HSCICDN_LOGO(activeBowlTeam?.logo_image_path || ''),
        inningsNumber: Number(liveInn.innings_number || 1),
        runs: Number(liveInn.runs ?? 0),
        wickets: Number(liveInn.wickets ?? 0),
        overs: String(liveInn.overs ?? '0.0'),
        overLimit: liveInn.over_limit ? String(liveInn.over_limit).replace(/\.0$/, '') : null,
        runRate: Number(liveInn.run_rate ?? 0),
        requiredRunRate:
          liveInn.required_run_rate !== null && liveInn.required_run_rate !== undefined
            ? Number(liveInn.required_run_rate)
            : null,
        target: Number(liveInn.target || 0) > 0 ? Number(liveInn.target) : null,
        remainingBalls:
          liveInn.remaining_balls !== undefined && liveInn.remaining_balls !== null
            ? Number(liveInn.remaining_balls)
            : null,
        striker: batters.find((b) => b.isStriker) || batters[0] || null,
        nonStriker: batters.find((b) => !b.isStriker) || batters[1] || null,
        currentBowler: bowlers.find((bw) => bw.isCurrent) || bowlers[bowlers.length - 1] || null,
        currentOverBalls
      }
    : null;

  const statusText = stripHtml(raw.live?.status || raw.match?.match_status || '');
  const state = /won by|tied|no result|abandoned|drawn/i.test(statusText) ? 'result' : activeScore ? 'live' : 'upcoming';

  const seriesName = raw.match?.series_name || lookupSeriesName(matchId) || inferSeriesFromTitle(raw.description || `${team1.name} vs ${team2.name}`);
  rememberSeriesName(matchId, seriesName);

  // Extract Match Info (playing XI, officials, toss, pitch/weather, H2H when present in upstream JSON)
  const tossWinner = raw.match?.toss_winner_team_id ? teamById.get(String(raw.match.toss_winner_team_id)) : null;
  const tossDecision = stripHtml(raw.match?.toss_decision_name || raw.match?.toss_decision || '');
  const toss = tossWinner
    ? `${tossWinner.name}${tossDecision ? ` elected to ${tossDecision.toLowerCase()}` : ' won the toss'}`
    : stripHtml(raw.match?.toss_text || '');

  const umpires = Array.isArray(raw.official)
    ? raw.official
        .map((o) => {
          const name = stripHtml(o.known_as || o.popular_name || o.name || '');
          const role = stripHtml(o.official_type_name || o.role || 'Official');
          return name ? { name, role } : null;
        })
        .filter(Boolean)
    : [];

  const playingXI = teams
    .map((t) => {
      const players = Array.isArray(t.player)
        ? t.player
            .map((p) => {
              const name = stripHtml(p.known_as || p.popular_name || p.card_long || p.name || '');
              if (!name) return null;
              return {
                id: String(p.player_id || name),
                name,
                role: stripHtml(p.player_role || p.role || p.batting_style || ''),
                isCaptain: Boolean(p.captain === '1' || p.captain === 1 || p.captain === true),
                isKeeper: Boolean(p.keeper === '1' || p.keeper === 1 || p.keeper === true)
              };
            })
            .filter(Boolean)
        : [];
      return {
        teamName: t.team_name || t.team_short_name || 'Team',
        teamShort: (t.team_abbreviation || (t.team_name || 'TM').slice(0, 3)).toUpperCase(),
        logoUrl: HSCICDN_LOGO(t.logo_image_path || t.logo_path || ''),
        players
      };
    })
    .filter((t) => t.players.length > 0);

  const rawH2H = Array.isArray(raw.head_to_head)
    ? raw.head_to_head
    : Array.isArray(raw.match?.head_to_head)
    ? raw.match.head_to_head
    : [];
  const headToHead = rawH2H.slice(0, 5).map((h, i) => ({
    id: String(h.match_id || i),
    summary: stripHtml(h.result || h.summary || h.description || h.title || ''),
    date: stripHtml(h.date || h.start_date_raw || ''),
    venue: stripHtml(h.venue || h.ground_name || '')
  })).filter((h) => h.summary);

  const matchInfo = {
    matchLabel: stripHtml(raw.match?.match_title || raw.match?.international_number || raw.description || ''),
    seriesName,
    format: raw.match?.international_valid === '1' ? raw.match?.match_class || 'INTL' : raw.match?.match_class || 'Live',
    venue: stripHtml(raw.match?.ground_name || ''),
    city: stripHtml(raw.match?.town_name || raw.match?.ground_city || ''),
    country: stripHtml(raw.match?.country_name || ''),
    dateText: stripHtml(raw.match?.start_datetime_gmt || raw.match?.start_date_raw || raw.match?.date || ''),
    toss,
    pitchCondition: stripHtml(raw.match?.pitch_condition || raw.match?.pitch || raw.centre?.pitch_report || ''),
    weather: stripHtml(raw.match?.weather_condition || raw.match?.weather || ''),
    umpires,
    playingXI,
    headToHead
  };

  // Extract structured scorecard per innings when available in upstream JSON
  const scorecard = parsedInnings.map((inn, idx) => {
    const rawInn = allInnings[idx] || {};
    const innBatRows = Array.isArray(rawInn.batting)
      ? rawInn.batting.map((b) => ({
          id: String(b.player_id || b.known_as || Math.random()),
          name: stripHtml(b.known_as || b.popular_name || b.name || 'Batter'),
          runs: Number(b.runs ?? 0),
          balls: Number(b.balls_faced ?? b.balls ?? 0),
          fours: Number(b.fours ?? 0),
          sixes: Number(b.sixes ?? 0),
          strikeRate: Number(b.strike_rate ?? 0),
          dismissal: stripHtml(b.dismissal_string || b.out_text || b.how_out || (b.live_current_name ? 'batting' : '')),
          isStriker: b.live_current_name === 'striker'
        }))
      : inn.isCurrent
      ? batters.map((b) => ({ ...b, dismissal: b.isStriker ? 'batting*' : 'batting' }))
      : [];
    const innBowlRows = Array.isArray(rawInn.bowling)
      ? rawInn.bowling.map((bw) => ({
          id: String(bw.player_id || bw.known_as || Math.random()),
          name: stripHtml(bw.known_as || bw.popular_name || bw.name || 'Bowler'),
          overs: String(bw.overs ?? '0.0'),
          maidens: Number(bw.maidens ?? 0),
          runs: Number(bw.conceded ?? bw.runs ?? 0),
          wickets: Number(bw.wickets ?? 0),
          economy: Number(bw.economy_rate ?? bw.economy ?? 0)
        }))
      : inn.isCurrent
      ? bowlers.map((bw) => ({ ...bw }))
      : [];
    const fowList = Array.isArray(rawInn.fall_of_wickets)
      ? rawInn.fall_of_wickets.map((f) => stripHtml(f.text || `${f.wicket_number}-${f.runs} (${f.player_name || ''}, ${f.overs || ''} ov)`)).filter(Boolean)
      : [];
    return {
      inningsNumber: inn.inningsNumber,
      battingTeam: inn.battingTeam,
      battingShort: inn.battingShort,
      runs: inn.runs,
      wickets: inn.wickets,
      overs: inn.overs,
      runRate: inn.runRate,
      extras: rawInn.extras !== undefined ? Number(rawInn.extras) : null,
      isCurrent: inn.isCurrent,
      batters: innBatRows,
      bowlers: innBowlRows,
      fallOfWickets: fowList
    };
  });

  const latestBall = deriveLatestBall({ recentOvers, commentary });

  return {
    matchId: String(matchId),
    title: raw.description || `${team1.name} vs ${team2.name}`,
    seriesName,
    venue: matchInfo.venue,
    format: matchInfo.format,
    status: statusText || 'Live update',
    state,
    team1,
    team2,
    activeInnings: activeScore,
    innings: parsedInnings,
    batters,
    bowlers,
    recentOvers,
    latestBall,
    matchInfo,
    scorecard,
    commentary: commentary.slice(0, 60),
    cricinfoUrl: `https://www.espncricinfo.com/ci/engine/match/${matchId}.html`,
    source: 'espncricinfo_live_json',
    limitedDetails: false,
    updatedAt: new Date().toISOString()
  };
}

function statMapFromCategories(statistics) {
  const map = {};
  for (const cat of Array.isArray(statistics?.categories) ? statistics.categories : []) {
    for (const st of Array.isArray(cat?.stats) ? cat.stats : []) {
      if (st?.name) map[st.name] = st.displayValue ?? st.value ?? '';
    }
  }
  return map;
}

function normalizePbpBallChip(item) {
  const ov = item?.over || {};
  const playDesc = String(item?.playType?.description || '').trim().toLowerCase();
  const shortText = String(item?.shortText || '');
  // Note: ov.runs and ov.wickets in ESPN playbyplay are OVER TOTALS, not per-ball values!
  // Always derive per-ball outcome from playType.description, shortText, and item.scoreValue.
  const isWicket =
    playDesc === 'out' ||
    /\bouts?\b/i.test(playDesc) ||
    /,\s*OUT\b/i.test(shortText);
  const isWide = playDesc === 'wide' || /\bwide\b/i.test(playDesc);
  const isNoBall = playDesc === 'no ball' || playDesc === 'noball' || /\bno\s*ball\b/i.test(playDesc);
  const isLegBye = playDesc === 'leg bye' || playDesc === 'legbye' || /\bleg\s*bye\b/i.test(playDesc);
  const isBye = !isLegBye && (playDesc === 'bye' || /\bbye\b/i.test(playDesc));
  const rawScore = Number(item?.scoreValue ?? 0);
  const runs =
    playDesc === 'six'
      ? rawScore || 6
      : playDesc === 'four'
      ? rawScore || 4
      : playDesc === 'no run'
      ? 0
      : Number.isFinite(rawScore)
      ? rawScore
      : 0;

  const isSix = !isWicket && !isWide && !isNoBall && !isLegBye && !isBye && (playDesc === 'six' || runs === 6);
  const isFour = !isWicket && !isWide && !isNoBall && !isLegBye && !isBye && (playDesc === 'four' || runs === 4);

  const label = isWicket
    ? 'W'
    : isWide
    ? (runs > 1 ? `${runs}wd` : 'WD')
    : isNoBall
    ? (runs > 1 ? `${runs}nb` : 'NB')
    : isLegBye
    ? `${runs || 1}lb`
    : isBye
    ? `${runs || 1}b`
    : runs === 0
    ? '•'
    : String(runs);

  return {
    over: Number(ov.number || 0),
    ballNum: Number(ov.ball || 0),
    runs,
    label,
    isWicket,
    isSix,
    isFour,
    isWide,
    isNoBall,
    isLegBye,
    isBye,
    countsAsLegal: !(isWide || isNoBall),
    isExtra: Boolean((isWide || isNoBall || isLegBye || isBye) && !isWicket)
  };
}

export function parseEspnSummaryDetail(matchId, summary, pbpItems = []) {
  const comp = summary?.header?.competitions?.[0] || {};
  const competitors = Array.isArray(comp.competitors) ? comp.competitors : [];
  const ordered = [...competitors].sort((a, b) => Number(a.order || 0) - Number(b.order || 0));

  const mapTeamObj = (c, idx) => {
    const t = c?.team || {};
    const name = String(t.displayName || t.name || `Team ${idx + 1}`).trim();
    const short = String(t.abbreviation || t.shortDisplayName || name.slice(0, 3)).toUpperCase();
    const logoUrl = String(t.logo || '').trim() || lookupTeamLogo(name, short);
    rememberTeamLogo(name, short, logoUrl);
    return { id: String(t.id || idx), name, short, logoUrl };
  };

  const team1 = mapTeamObj(ordered[0], 0);
  const team2 = mapTeamObj(ordered[1], 1);
  const teamById = new Map([
    [team1.id, team1],
    [team2.id, team2]
  ]);

  const rawInnings = [];
  for (const c of ordered) {
    const t = mapTeamObj(c, 0);
    for (const ls of Array.isArray(c?.linescores) ? c.linescores : []) {
      const st = statMapFromCategories(ls.statistics);
      const runs = Number(ls.runs ?? st.runs ?? 0);
      const wickets = Number(ls.wickets ?? st.wickets ?? 0);
      const hasScore = Boolean(ls.score || Number(st.balls || 0) > 0 || runs > 0 || wickets > 0 || ls.isBatting);
      if (!hasScore) continue;
      rawInnings.push({
        period: Number(ls.period || 1),
        teamId: t.id,
        battingTeam: t.name,
        battingShort: t.short,
        battingLogo: t.logoUrl,
        runs,
        wickets,
        overs: String(st.overs || ls.overs || '0.0'),
        overLimit: st.overLimit ? String(st.overLimit).replace(/\.0$/, '') : null,
        runRate: Number(st.runRate || 0),
        extras: st.extras !== undefined && st.extras !== '' ? Number(st.extras) : null,
        target: Number(ls.target || st.target || 0) > 0 ? Number(ls.target || st.target) : null,
        ballLimit: Number(st.ballLimit || 0),
        ballsUsed: Number(st.balls || 0),
        isCurrent: Boolean(ls.isBatting || ls.isCurrent === 1)
      });
    }
  }
  rawInnings.sort((a, b) => a.period - b.period);

  const rosters = Array.isArray(summary?.rosters) ? summary.rosters : [];
  const rosterByTeamId = new Map(rosters.map((r) => [String(r.team?.id || ''), r]));

  const buildInningsRosterStats = (inn) => {
    const batTeamId = inn.teamId;
    const bowlTeamId = batTeamId === team1.id ? team2.id : team1.id;
    const batRoster = rosterByTeamId.get(batTeamId)?.roster || [];
    const bowlRoster = rosterByTeamId.get(bowlTeamId)?.roster || [];

    const batters = [];
    for (const p of batRoster) {
      const pLine = (Array.isArray(p.linescores) ? p.linescores : []).find((l) => Number(l.period) === inn.period);
      const st = statMapFromCategories(pLine?.linescores?.[0]?.statistics);
      if (st.batted !== '1' && p.activeName !== 'striker' && p.activeName !== 'non-striker') continue;
      const rawDismissal = String(st.dismissalCard || '').trim();
      const isNotOut =
        st.notouts === '1' ||
        p.activeName === 'striker' ||
        p.activeName === 'non-striker' ||
        /^not\s*out$/i.test(rawDismissal);
      const dismissal = isNotOut ? '' : rawDismissal || (st.outs === '1' ? 'out' : '');
      batters.push({
        id: String(p.athlete?.id || p.athlete?.displayName || batters.length),
        name: p.athlete?.battingName || p.athlete?.displayName || 'Batter',
        runs: Number(st.runs || 0),
        balls: Number(st.ballsFaced || 0),
        fours: Number(st.fours || 0),
        sixes: Number(st.sixes || 0),
        strikeRate: Number(st.strikeRate || 0),
        isStriker: p.activeName === 'striker',
        status: p.activeName || 'batting',
        dismissal,
        _pos: Number(st.battingPosition || 99)
      });
    }
    batters.sort((a, b) => a._pos - b._pos);

    const bowlers = [];
    for (const p of bowlRoster) {
      const pLine = (Array.isArray(p.linescores) ? p.linescores : []).find((l) => Number(l.period) === inn.period);
      const st = statMapFromCategories(pLine?.linescores?.[0]?.statistics);
      if (st.bowled !== '1' && p.activeName !== 'current bowler') continue;
      bowlers.push({
        id: String(p.athlete?.id || p.athlete?.displayName || bowlers.length),
        name: p.athlete?.battingName || p.athlete?.displayName || 'Bowler',
        overs: String(st.overs || '0.0'),
        maidens: Number(st.maidens || 0),
        runs: Number(st.conceded || 0),
        wickets: Number(st.wickets || 0),
        economy: Number(st.economyRate || 0),
        isCurrent: p.activeName === 'current bowler',
        status: p.activeName || 'bowling',
        _pos: Number(st.bowlingPosition || 99)
      });
    }
    bowlers.sort((a, b) => a._pos - b._pos);

    // Fallback to summary.matchcards when rosters lack active/linescore stats (e.g. domestic matches)
    const matchcards = Array.isArray(summary?.matchcards) ? summary.matchcards : [];
    if (batters.length === 0) {
      const batCard = matchcards.find(
        (mc) =>
          /batting/i.test(String(mc?.headline || '')) &&
          (Number(mc?.inningsNumber || 0) === Number(inn.period || 1) ||
            normalizeTeamToken(mc?.teamName) === normalizeTeamToken(inn.battingTeam))
      );
      if (Array.isArray(batCard?.playerDetails)) {
        batCard.playerDetails.forEach((pd, idx) => {
          const runs = Number(pd.runs || 0);
          const balls = Number(pd.ballsFaced || 0);
          const rawDism = String(pd.dismissal || '').trim();
          const notOut = !rawDism || /^not\s*out$/i.test(rawDism);
          batters.push({
            id: String(pd.playerID || idx),
            name: String(pd.playerName || 'Batter').trim(),
            runs,
            balls,
            fours: Number(pd.fours || 0),
            sixes: Number(pd.sixes || 0),
            strikeRate: balls > 0 ? Number(((runs * 100) / balls).toFixed(2)) : 0,
            isStriker: notOut && batters.filter((b) => !b.dismissal).length === 0,
            status: notOut ? 'batting' : 'out',
            dismissal: notOut ? '' : rawDism,
            _pos: idx + 1
          });
        });
      }
    }

    if (bowlers.length === 0) {
      const bowlCard = matchcards.find(
        (mc) =>
          /bowling/i.test(String(mc?.headline || '')) &&
          (Number(mc?.inningsNumber || 0) === Number(inn.period || 1) ||
            normalizeTeamToken(mc?.teamName) !== normalizeTeamToken(inn.battingTeam))
      );
      if (Array.isArray(bowlCard?.playerDetails)) {
        bowlCard.playerDetails.forEach((pd, idx) => {
          const oversStr = String(pd.overs || '0.0');
          const runs = Number(pd.conceded ?? pd.runs ?? 0);
          bowlers.push({
            id: String(pd.playerID || idx),
            name: String(pd.playerName || 'Bowler').trim(),
            overs: oversStr,
            maidens: Number(pd.maidens || 0),
            runs,
            wickets: Number(pd.wickets || 0),
            economy: Number(pd.economy || pd.econ || 0),
            isCurrent: idx === 0,
            status: idx === 0 ? 'current bowler' : 'bowling',
            _pos: idx + 1
          });
        });
      }
    }

    return {
      batters: batters.map(({ _pos, ...rest }) => rest),
      bowlers: bowlers.map(({ _pos, ...rest }) => rest)
    };
  };

  const scorecard = rawInnings.map((inn, idx) => {
    const { batters, bowlers } = buildInningsRosterStats(inn);
    return {
      inningsNumber: inn.period || idx + 1,
      battingTeam: inn.battingTeam,
      battingShort: inn.battingShort,
      runs: inn.runs,
      wickets: inn.wickets,
      overs: inn.overs,
      runRate: inn.runRate,
      extras: inn.extras,
      isCurrent: inn.isCurrent,
      batters,
      bowlers,
      fallOfWickets: []
    };
  });

  const activeRaw = rawInnings.find((i) => i.isCurrent) || rawInnings[rawInnings.length - 1] || null;
  const activeCard = activeRaw
    ? scorecard.find((s) => s.inningsNumber === activeRaw.period) || scorecard[scorecard.length - 1]
    : null;
  const activeBatters = activeCard ? activeCard.batters.filter((b) => !b.dismissal) : [];
  const activeBowlers = activeCard
    ? activeCard.bowlers.filter((bw) => bw.isCurrent).concat(activeCard.bowlers.filter((bw) => !bw.isCurrent)).slice(0, 2)
    : [];

  const activePeriod = activeRaw?.period || 1;
  const periodPbp = (Array.isArray(pbpItems) ? pbpItems : []).filter(
    (it) => !it.period || Number(it.period) === Number(activePeriod)
  );
  const oversMap = new Map();
  for (const it of periodPbp) {
    const ovNum = Number(it?.over?.number || 0);
    if (ovNum <= 0) continue;
    if (!oversMap.has(ovNum)) oversMap.set(ovNum, []);
    oversMap.get(ovNum).push(normalizePbpBallChip(it));
  }
  const recentOvers = Array.from(oversMap.entries())
    .sort((a, b) => a[0] - b[0])
    .slice(-10)
    .map(([over, balls]) => ({ over, balls }));
  const currentOverBalls = recentOvers.length > 0 ? recentOvers[recentOvers.length - 1].balls : [];

  const commentary = [...(Array.isArray(pbpItems) ? pbpItems : [])]
    .reverse()
    .map((it, idx) => {
      const chip = normalizePbpBallChip(it);
      const shortText = String(it?.shortText || '').trim();
      const players = shortText.includes(',') ? shortText.split(',')[0].trim() : shortText;
      const text = stripHtml(it?.text || '');
      const event = chip.isWicket
        ? 'OUT'
        : chip.isSix
        ? 'SIX'
        : chip.isFour
        ? 'FOUR'
        : chip.isWide
        ? (chip.runs > 1 ? `${chip.runs} wides` : '1 wide')
        : chip.isNoBall
        ? (chip.runs > 1 ? `${chip.runs} no balls` : '1 no ball')
        : chip.isLegBye
        ? `${chip.runs || 1} leg bye`
        : chip.isBye
        ? `${chip.runs || 1} bye`
        : chip.runs === 0
        ? 'no run'
        : `${chip.runs} run${chip.runs === 1 ? '' : 's'}`;
      return {
        id: String(it.id || `${it.period}-${it.sequence || idx}`),
        innings: Number(it.period || 1),
        over: Number(it?.over?.number || 0),
        oversActual: it?.over?.actual !== undefined ? String(it.over.actual) : '',
        players: players || `${team1.short} vs ${team2.short}`,
        event,
        dismissal: chip.isWicket ? String(it?.playType?.description || 'OUT').trim() : '',
        text,
        speedKph: '',
        isWicket: chip.isWicket,
        isSix: chip.isSix,
        isFour: chip.isFour
      };
    })
    .filter((c) => c.oversActual || c.text)
    .slice(0, 60);

  const latestPbp = Array.isArray(pbpItems) && pbpItems.length > 0 ? pbpItems[pbpItems.length - 1] : null;
  const latestChip = latestPbp ? normalizePbpBallChip(latestPbp) : null;
  const latestBall = latestChip
    ? {
        label: latestChip.label,
        event: commentary[0]?.event || '',
        kind: latestChip.isWicket
          ? 'wicket'
          : latestChip.isSix
          ? 'six'
          : latestChip.isFour
          ? 'four'
          : latestChip.isExtra
          ? 'extra'
          : latestChip.label === '•'
          ? 'dot'
          : 'run',
        over: latestChip.over || 0,
        oversActual: commentary[0]?.oversActual || ''
      }
    : null;

  const bowlTeam = activeRaw
    ? teamById.get(activeRaw.teamId === team1.id ? team2.id : team1.id) || team2
    : team2;

  let remainingBalls = null;
  let requiredRunRate = null;
  if (activeRaw && activeRaw.ballLimit > 0) {
    remainingBalls = Math.max(0, activeRaw.ballLimit - activeRaw.ballsUsed);
    if (activeRaw.target && remainingBalls > 0) {
      const needed = Math.max(0, activeRaw.target - activeRaw.runs);
      requiredRunRate = Number(((needed * 6) / remainingBalls).toFixed(2));
    }
  }

  const activeScore = activeRaw
    ? {
        battingTeam: activeRaw.battingTeam,
        battingShort: activeRaw.battingShort,
        battingLogo: activeRaw.battingLogo,
        bowlingTeam: bowlTeam.name,
        bowlingShort: bowlTeam.short,
        bowlingLogo: bowlTeam.logoUrl,
        inningsNumber: activeRaw.period || 1,
        runs: activeRaw.runs,
        wickets: activeRaw.wickets,
        overs: activeRaw.overs,
        overLimit: activeRaw.overLimit,
        runRate: activeRaw.runRate,
        requiredRunRate,
        target: activeRaw.target,
        remainingBalls,
        striker: activeBatters.find((b) => b.isStriker) || activeBatters[0] || null,
        nonStriker: activeBatters.find((b) => !b.isStriker) || activeBatters[1] || null,
        currentBowler: activeBowlers.find((bw) => bw.isCurrent) || activeBowlers[0] || null,
        currentOverBalls
      }
    : null;

  const statusObj = comp.status || {};
  const typeState = String(statusObj.type?.state || '').toLowerCase();
  const statusText = String(statusObj.summary || statusObj.type?.description || statusObj.type?.detail || '').trim();
  const state = typeState === 'post' ? 'result' : typeState === 'in' || activeScore ? 'live' : 'upcoming';

  const playingXI = rosters
    .map((r) => {
      const t = teamById.get(String(r.team?.id || '')) || { name: r.team?.displayName || 'Team', short: r.team?.abbreviation || 'TM', logoUrl: '' };
      const players = (Array.isArray(r.roster) ? r.roster : [])
        .filter((p) => p.starter !== false)
        .slice(0, 11)
        .map((p, idx) => ({
          id: String(p.athlete?.id || idx),
          name: p.athlete?.displayName || p.athlete?.battingName || 'Player',
          role: p.position?.name && p.position.name !== 'Unknown' ? p.position.name : '',
          isCaptain: Boolean(p.captain),
          isKeeper: false
        }));
      return players.length > 0 ? { teamName: t.name, teamShort: t.short, logoUrl: t.logoUrl, players } : null;
    })
    .filter(Boolean);

  const venueObj = summary?.gameInfo?.venue || {};
  const seriesName = lookupSeriesName(matchId) || inferSeriesFromTitle(`${team1.name} vs ${team2.name}`);
  const notes = Array.isArray(summary?.notes) ? summary.notes.map((n) => stripHtml(n.text || n.headline || '')).filter(Boolean) : [];
  const tossNote = notes.find((n) => /toss|elected|chose|opt to/i.test(n)) || (/toss/i.test(statusText) ? statusText : '');
  const format = String(comp.class?.eventType || comp.description || 'Live');

  const matchInfo = {
    matchLabel: String(comp.description || '').trim(),
    seriesName,
    format,
    venue: String(venueObj.fullName || venueObj.shortName || '').trim(),
    city: String(venueObj.address?.city || '').trim(),
    country: String(venueObj.address?.country || '').trim(),
    dateText: comp.date || '',
    toss: tossNote,
    pitchCondition: '',
    weather: '',
    umpires: [],
    playingXI,
    headToHead: []
  };

  return {
    matchId: String(matchId),
    title: `${team1.name} vs ${team2.name}`,
    seriesName,
    venue: matchInfo.venue,
    format: matchInfo.format,
    status: statusText || 'Live update',
    state,
    team1,
    team2,
    activeInnings: activeScore,
    innings: rawInnings.map((i, idx) => ({
      inningsNumber: i.period || idx + 1,
      battingTeam: i.battingTeam,
      battingShort: i.battingShort,
      runs: i.runs,
      wickets: i.wickets,
      overs: i.overs,
      overLimit: i.overLimit,
      runRate: i.runRate,
      isCurrent: i.isCurrent,
      eventName: null
    })),
    batters: activeBatters,
    bowlers: activeBowlers,
    recentOvers,
    latestBall,
    matchInfo,
    scorecard,
    commentary,
    cricinfoUrl: `https://www.espncricinfo.com/ci/engine/match/${matchId}.html`,
    source: 'espn_summary_api',
    limitedDetails: false,
    updatedAt: new Date().toISOString()
  };
}

export function getMatchFingerprint(detail) {
  if (!detail) return '';
  const a = detail.activeInnings;
  const lastComm = detail.commentary?.[0];
  return [
    a?.battingShort || '',
    a?.runs ?? '',
    a?.wickets ?? '',
    a?.overs ?? '',
    lastComm?.id || '',
    detail.status || '',
    detail.state || ''
  ].join('|');
}

export function computeMatchDelta(prev, next) {
  if (!prev || !next) return { changed: true, ballEvent: null, segment: null };
  const prevA = prev.activeInnings;
  const nextA = next.activeInnings;
  const runDiff = (nextA?.runs ?? 0) - (prevA?.runs ?? 0);
  const wicketDiff = (nextA?.wickets ?? 0) - (prevA?.wickets ?? 0);
  const lb = next.latestBall;
  const commEvent = String(next.commentary?.[0]?.event || '');
  const isNoBall = lb?.kind === 'noball' || /nb$/i.test(String(lb?.label || '')) || /\bno[\s-]?ball\b/i.test(commEvent);

  let ballEvent = null;
  let segment = null;
  if (wicketDiff > 0) {
    ballEvent = 'WICKET!';
    segment = 'wicket';
  } else if (isNoBall && (next.commentary?.[0]?.id !== prev.commentary?.[0]?.id || runDiff > 0)) {
    ballEvent = 'NO BALL!';
    segment = 'noball';
  } else if (runDiff >= 6) {
    ballEvent = 'SIX!';
    segment = 'six';
  } else if (runDiff === 4) {
    ballEvent = 'FOUR!';
    segment = 'four';
  } else if (runDiff > 0) {
    ballEvent = `${runDiff} run${runDiff === 1 ? '' : 's'}`;
  }

  return {
    changed: getMatchFingerprint(prev) !== getMatchFingerprint(next),
    runDiff,
    wicketDiff,
    ballEvent,
    segment,
    scoreChanged: runDiff !== 0 || wicketDiff !== 0 || (prevA?.overs || '') !== (nextA?.overs || '')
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
  if (!a) return { answer: `${detail.title}: ${detail.status}.`, refused: false };

  if (detail.limitedDetails) {
    const scoreText = detail.innings.map((i) => `${i.battingTeam} ${i.runs}/${i.wickets}`).join(' vs ') || detail.title;
    return { answer: `Live score: ${scoreText}. ${detail.status}.`, refused: false };
  }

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
      parts.push(`${bowler.name} has figures of ${bowler.wickets}/${bowler.runs} in ${bowler.overs} overs (economy ${bowler.economy}).`);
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
    if (detail.bowlers.length === 0) return { answer: 'Current bowling figures are not reported yet.', refused: false };
    const list = detail.bowlers.map((bw) => `${bw.name} ${bw.wickets}/${bw.runs} (${bw.overs} ov, econ ${bw.economy})`).join(' · ');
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
    return { answer: `${last.oversActual} ${last.players} — ${last.event}${last.text ? `: ${last.text}` : ''}`, refused: false };
  }

  const allInn = detail.innings.map((i) => `${i.battingShort} ${i.runs}/${i.wickets}${i.overs ? ` (${i.overs} ov)` : ''}`).join(' · ');
  return { answer: `${detail.title}. ${allInn || `${a.battingTeam} ${a.runs}/${a.wickets}`}. ${detail.status}.`, refused: false };
}

export function createWorldMatchesService({ ai = null, db = null } = {}) {
  let dbRef = db;
  let listCache = null;
  let listFetchedAt = 0;
  let listEtag = null;
  let listLastModified = null;
  let espnEtag = null;
  let espnLastModified = null;

  // Per-match conditional HTTP cache (ETag / If-None-Match / Last-Modified)
  const detailCache = new Map(); // id -> { data, fetchedAt, etag, lastModified, fingerprint }
  // Strictly isolated per-match internet prediction cache
  const predictionCache = new Map(); // id -> { prediction, fetchedAt }
  // Per-ball Gemini commentary cache so polling never duplicates LLM calls
  const aiCommentaryCache = new Map(); // cacheKey -> text
  let cricbuzzDirCache = { fetchedAt: 0, entries: [] };

  async function getCricbuzzDirectory() {
    const now = Date.now();
    if (cricbuzzDirCache.entries.length > 0 && now - cricbuzzDirCache.fetchedAt < CRICBUZZ_DIR_TTL_MS) {
      return cricbuzzDirCache.entries;
    }
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3500);
      const res = await fetch(CRICBUZZ_LIVE_SCORES_URL, {
        signal: controller.signal,
        headers: { 'User-Agent': USER_AGENT, Accept: 'text/html' }
      });
      clearTimeout(timer);
      if (!res.ok) return cricbuzzDirCache.entries;
      const html = await res.text();
      const seen = new Set();
      const entries = [];
      for (const m of html.matchAll(/\/live-cricket-scores\/(\d+)\/([a-z0-9-]+)/gi)) {
        const path = m[0];
        if (seen.has(path)) continue;
        seen.add(path);
        entries.push({
          cbId: m[1],
          slug: m[2].toLowerCase(),
          url: `https://www.cricbuzz.com${path}`
        });
      }
      cricbuzzDirCache = { fetchedAt: now, entries };
      return entries;
    } catch {
      return cricbuzzDirCache.entries;
    }
  }

  function findCricbuzzMatchUrl(entries, team1, team2) {
    const t1Tokens = [team1?.name, team1?.short].map(normalizeTeamToken).filter((t) => t.length >= 2);
    const t2Tokens = [team2?.name, team2?.short].map(normalizeTeamToken).filter((t) => t.length >= 2);
    if (t1Tokens.length === 0 || t2Tokens.length === 0) return null;

    for (const entry of entries) {
      const slugNorm = entry.slug.replace(/[^a-z0-9]/g, '');
      const hasT1 = t1Tokens.some((tok) => slugNorm.includes(tok));
      const hasT2 = t2Tokens.some((tok) => slugNorm.includes(tok));
      if (hasT1 && hasT2) return entry.url;
    }
    return null;
  }

  function getCachedPrediction(matchId) {
    const id = String(matchId || '');
    return predictionCache.get(id)?.prediction || null;
  }

  async function fetchIsolatedInternetPrediction(matchObj, { summaryJson = null } = {}) {
    const id = String(matchObj?.matchId || matchObj?.id || '').replace(/[^0-9]/g, '');
    if (!id) return null;
    const now = Date.now();
    const cached = predictionCache.get(id);
    if (cached && now - cached.fetchedAt < PREDICTION_CACHE_TTL_MS) {
      return cached.prediction;
    }

    const team1 = matchObj?.team1 || (Array.isArray(matchObj?.teamDetails) ? matchObj.teamDetails[0] : null);
    const team2 = matchObj?.team2 || (Array.isArray(matchObj?.teamDetails) ? matchObj.teamDetails[1] : null);

    // 1. Check ESPN summary predictor if already present
    const espnPred = summaryJson ? extractEspnPrediction(summaryJson, team1, team2, id) : null;
    if (espnPred) {
      predictionCache.set(id, { prediction: espnPred, fetchedAt: now });
      return espnPred;
    }

    // 2. Fetch isolated Cricbuzz live win probability for this specific matchId only
    if (process.env.NODE_ENV !== 'test') {
      try {
        const dir = await getCricbuzzDirectory();
        const cbUrl = findCricbuzzMatchUrl(dir, team1, team2);
        if (cbUrl) {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 3500);
          const res = await fetch(cbUrl, {
            signal: controller.signal,
            headers: { 'User-Agent': USER_AGENT, Accept: 'text/html' }
          });
          clearTimeout(timer);
          if (res.ok) {
            const html = await res.text();
            const extracted = extractCricbuzzWinProbability(html, team1, team2, id, cbUrl);
            if (extracted) {
              predictionCache.set(id, { prediction: extracted, fetchedAt: now });
              return extracted;
            }
          }
        }
      } catch {
        // Fall through cleanly
      }
    }

    const unavailable = {
      available: false,
      matchId: id,
      team1Name: team1?.name || 'Team 1',
      team1Short: team1?.short || 'T1',
      team2Name: team2?.name || 'Team 2',
      team2Short: team2?.short || 'T2',
      source: null,
      reason: 'Live internet win probability is not published for this match yet.',
      updatedAt: new Date().toISOString()
    };
    predictionCache.set(id, { prediction: unavailable, fetchedAt: now });
    return unavailable;
  }

  async function enrichCommentaryWithAI(matchId, detail) {
    const items = Array.isArray(detail?.commentary) ? detail.commentary : [];
    if (items.length === 0) return detail;

    const getItemKey = (item) => `${matchId}:${item.id || item.oversActual}:${item.event}`;

    // 1. Apply in-memory cached commentary across all items first
    let hasMemoryMiss = false;
    for (const item of items.slice(0, 30)) {
      const key = getItemKey(item);
      if (aiCommentaryCache.has(key)) {
        item.text = aiCommentaryCache.get(key);
        item.aiSource = 'gemini';
      } else {
        hasMemoryMiss = true;
      }
    }

    // 2. Check shared DB temporary commentary cache so all users see the same commentary without duplicate API calls
    if (hasMemoryMiss && dbRef && typeof dbRef.getCachedWorldCommentary === 'function') {
      try {
        const dbCached = await Promise.race([
          Promise.resolve(dbRef.getCachedWorldCommentary(matchId)),
          new Promise((resolve) => setTimeout(() => resolve({}), 800))
        ]);
        if (dbCached && typeof dbCached === 'object') {
          for (const item of items.slice(0, 30)) {
            const key = getItemKey(item);
            const hit = dbCached[key];
            if (hit?.text) {
              aiCommentaryCache.set(key, hit.text);
              item.text = hit.text;
              item.aiSource = hit.aiSource || 'gemini';
            }
          }
        }
      } catch {
        // Ignore transient DB cache read errors
      }
    }

    if (!ai || typeof ai.generateRealBallCommentary !== 'function' || ai.getProviderName?.() === 'grounded') {
      return detail;
    }

    const topItems = items.slice(0, 3);
    const active = detail.activeInnings;
    const context = {
      matchTitle: detail.title,
      battingShort: active?.battingShort || '',
      scoreLine: active ? `${active.runs}/${active.wickets}` : '',
      overs: active?.overs || ''
    };

    const newlyGenerated = [];
    const tasks = topItems.map(async (item) => {
      const key = getItemKey(item);
      if (aiCommentaryCache.has(key)) {
        item.text = aiCommentaryCache.get(key);
        item.aiSource = 'gemini';
        return;
      }
      const res = await ai.generateRealBallCommentary(
        {
          text: item.text,
          oversActual: item.oversActual,
          event: item.event,
          batsman: item.players,
          bowler: ''
        },
        context
      );
      if (res?.text && res.source !== 'grounded') {
        if (aiCommentaryCache.size > 400) {
          const firstKey = aiCommentaryCache.keys().next().value;
          if (firstKey) aiCommentaryCache.delete(firstKey);
        }
        aiCommentaryCache.set(key, res.text);
        item.text = res.text;
        item.aiSource = res.source;
        newlyGenerated.push({
          cacheKey: key,
          matchId: String(matchId),
          text: res.text,
          aiSource: res.source
        });
      }
    });

    // Non-blocking cap: never stall live score delivery beyond 2.8s
    await Promise.race([
      Promise.allSettled(tasks),
      new Promise((resolve) => setTimeout(resolve, 2800))
    ]);

    // 3. Persist newly generated commentary to shared DB cache for other users / serverless instances
    if (newlyGenerated.length > 0 && dbRef && typeof dbRef.saveCachedWorldCommentary === 'function') {
      Promise.resolve(dbRef.saveCachedWorldCommentary(newlyGenerated)).catch(() => {});
    }

    return detail;
  }

  const metrics = {
    polls: 0,
    hits304: 0,
    rssFallbacks: 0,
    avgFetchMs: 0,
    lastFetchAt: null,
    lastChangeAt: null
  };

  function recordLatency(ms) {
    metrics.avgFetchMs = metrics.avgFetchMs === 0 ? ms : Math.round(metrics.avgFetchMs * 0.75 + ms * 0.25);
    metrics.lastFetchAt = new Date().toISOString();
  }

  async function fetchEspnScorepanel() {
    const t0 = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    const headers = {
      'User-Agent': USER_AGENT,
      Accept: 'application/json, text/plain, */*'
    };
    if (espnEtag) headers['If-None-Match'] = espnEtag;
    if (espnLastModified) headers['If-Modified-Since'] = espnLastModified;

    try {
      metrics.polls += 1;
      const res = await fetch(ESPN_SCOREPANEL_URL, { signal: controller.signal, headers });
      recordLatency(Date.now() - t0);

      if (res.status === 304 && listCache?.source === 'espn_scorepanel') {
        metrics.hits304 += 1;
        return listCache.matches;
      }
      if (!res.ok) throw new Error(`ESPN scorepanel HTTP ${res.status}`);

      espnEtag = res.headers.get('etag') || espnEtag;
      espnLastModified = res.headers.get('last-modified') || espnLastModified;
      const json = await res.json();
      const items = parseEspnScorepanel(json);
      const logoMap = await resolveSeriesLogos(items.map((m) => m.seriesId));
      return items.map((m) => ({
        ...m,
        seriesLogoUrl: logoMap[m.seriesId] || ''
      }));
    } finally {
      clearTimeout(timer);
    }
  }

  async function fetchRssLive() {
    const t0 = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    const headers = {
      'User-Agent': USER_AGENT,
      Accept: 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8'
    };
    if (listEtag) headers['If-None-Match'] = listEtag;
    if (listLastModified) headers['If-Modified-Since'] = listLastModified;

    try {
      metrics.polls += 1;
      const res = await fetch(CRICINFO_RSS_URL, { signal: controller.signal, headers });
      recordLatency(Date.now() - t0);

      if (res.status === 304 && listCache) {
        metrics.hits304 += 1;
        return listCache.matches;
      }
      if (!res.ok) throw new Error(`RSS HTTP ${res.status}`);

      listEtag = res.headers.get('etag') || listEtag;
      listLastModified = res.headers.get('last-modified') || listLastModified;
      const xml = await res.text();
      return parseCricinfoRss(xml);
    } finally {
      clearTimeout(timer);
    }
  }

  function attachCachedLatestBalls(matches) {
    if (!Array.isArray(matches)) return matches;
    return matches.map((m) => {
      const id = String(m.id || '').replace(/[^0-9]/g, '');
      const cached = detailCache.get(id)?.data;
      const cachedPred = getCachedPrediction(id);
      if (cached?.latestBall || cachedPred) {
        return {
          ...m,
          ...(cached?.latestBall ? { latestBall: cached.latestBall } : {}),
          ...(cachedPred ? { prediction: cachedPred } : {})
        };
      }
      return m;
    });
  }

  async function getWorldMatches({ forceRefresh = false } = {}) {
    const now = Date.now();
    if (!forceRefresh && listCache && now - listFetchedAt < LIST_CACHE_TTL_MS) {
      return { ...listCache, matches: attachCachedLatestBalls(listCache.matches) };
    }

    if (config.worldFeedEnabled === false) {
      return { matches: [], source: 'disabled', liveConnected: false, fetchedAt: new Date().toISOString() };
    }

    if (config.cricketDataApiKey) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 6000);
        const res = await fetch(
          `https://api.cricapi.com/v1/currentMatches?apikey=${encodeURIComponent(config.cricketDataApiKey)}&offset=0`,
          { signal: controller.signal }
        );
        clearTimeout(timer);
        if (res.ok) {
          const json = await res.json();
          if (Array.isArray(json?.data) && json.data.length > 0) {
            const matches = json.data.slice(0, 20).map((m) => {
              const scoreText = Array.isArray(m.score)
                ? m.score.map((s) => `${s.inning.split(' ')[0]} ${s.r}/${s.w}`).join(' v ')
                : '';
              return {
                id: String(m.id),
                title: scoreText || m.name,
                series: m.series_id ? 'International / League' : inferSeriesFromTitle(m.name),
                status: m.status || m.name,
                state: m.matchEnded ? 'result' : m.matchStarted ? 'live' : 'upcoming',
                format: String(m.matchType || 'T20').toUpperCase(),
                teams: Array.isArray(m.teamInfo) ? m.teamInfo.map((t) => t.shortname || 'TM').slice(0, 2) : [],
                url: 'https://www.cricketdata.org/',
                updatedAt: new Date().toISOString(),
                source: 'cricketdata_api'
              };
            });
            listCache = { matches, source: 'cricketdata_api', liveConnected: true, fetchedAt: new Date().toISOString() };
            listFetchedAt = now;
            return listCache;
          }
        }
      } catch {
        // Fall through to RSS
      }
    }

    try {
      const matches = await fetchEspnScorepanel();
      if (matches.length > 0) {
        const enriched = attachCachedLatestBalls(matches);
        listCache = { matches: enriched, source: 'espn_scorepanel', liveConnected: true, fetchedAt: new Date().toISOString() };
        listFetchedAt = now;
        // Opportunistically warm live match details (bounded) so cards receive real latestBall chips on subsequent polls
        const liveToWarm = enriched.filter((m) => m.state === 'live' && !m.latestBall && /^\d+$/.test(String(m.id))).slice(0, 4);
        if (liveToWarm.length > 0 && process.env.NODE_ENV !== 'test') {
          Promise.allSettled(liveToWarm.map((m) => getMatchDetail(m.id).catch(() => null)));
        }
        return listCache;
      }
    } catch {
      // Fall through to RSS live feed
    }

    try {
      const matches = await fetchRssLive();
      listCache = { matches: attachCachedLatestBalls(matches), source: 'espncricinfo_rss', liveConnected: true, fetchedAt: new Date().toISOString() };
      listFetchedAt = now;
      return listCache;
    } catch (err) {
      if (listCache) return { ...listCache, stale: true, error: err.message };
      return {
        matches: [],
        source: 'unavailable',
        liveConnected: false,
        fetchedAt: new Date().toISOString(),
        error: `Could not reach live ESPNcricinfo feed: ${err.message}`
      };
    }
  }

  function getCachedDetail(matchId) {
    const id = String(matchId || '').replace(/[^0-9]/g, '');
    return detailCache.get(id)?.data || null;
  }

  async function finalizeDetail(id, parsed, { summaryJson = null, cached = null, now = Date.now(), etag = null, lastModified = null } = {}) {
    const [prediction] = await Promise.all([
      fetchIsolatedInternetPrediction(parsed, { summaryJson }),
      enrichCommentaryWithAI(id, parsed)
    ]);
    parsed.prediction = prediction;
    const fingerprint = getMatchFingerprint(parsed);
    if (cached?.fingerprint && cached.fingerprint !== fingerprint) {
      metrics.lastChangeAt = new Date().toISOString();
    }
    detailCache.set(id, {
      data: parsed,
      fetchedAt: now,
      etag,
      lastModified,
      fingerprint
    });
    return parsed;
  }

  async function getMatchDetail(matchId, { forceRefresh = false } = {}) {
    const id = String(matchId || '').replace(/[^0-9]/g, '');
    if (!id) throw new Error('Invalid Cricinfo match ID');

    const now = Date.now();
    const cached = detailCache.get(id);
    if (!forceRefresh && cached && now - cached.fetchedAt < DETAIL_CACHE_TTL_MS) {
      return cached.data;
    }

    const t0 = Date.now();
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const headers = {
        'User-Agent': USER_AGENT,
        Accept: 'application/json, text/plain, */*',
        'Accept-Language': 'en-US,en;q=0.9',
        Referer: `https://www.espncricinfo.com/ci/engine/match/${id}.html`
      };
      // Conditional HTTP polling: upstream returns 304 Not Modified when no new ball arrived!
      if (!forceRefresh && cached?.etag) headers['If-None-Match'] = cached.etag;
      if (!forceRefresh && cached?.lastModified) headers['If-Modified-Since'] = cached.lastModified;

      metrics.polls += 1;
      const res = await fetch(MATCH_JSON_URL(id), { signal: controller.signal, headers });
      clearTimeout(timer);
      recordLatency(Date.now() - t0);

      if (res.status === 304 && cached?.data) {
        metrics.hits304 += 1;
        cached.fetchedAt = now;
        if (!cached.data.prediction) {
          cached.data.prediction = await fetchIsolatedInternetPrediction(cached.data);
        }
        return cached.data;
      }

      if (res.ok) {
        const raw = await res.json();
        const parsed = parseCricinfoMatchJson(id, raw);
        return await finalizeDetail(id, parsed, {
          cached,
          now,
          etag: res.headers.get('etag') || null,
          lastModified: res.headers.get('last-modified') || null
        });
      }
    } catch {
      // Fall through to ESPN Summary API / RSS fallback
    }

    // Cloud-safe ESPN Summary + PlayByPlay API (works on Vercel / AWS where espncricinfo.com returns 403)
    try {
      let seriesId = lookupSeriesId(id);
      if (!seriesId) {
        await getWorldMatches({ forceRefresh: false });
        seriesId = lookupSeriesId(id);
      }
      if (seriesId) {
        const headers = { 'User-Agent': USER_AGENT, Accept: 'application/json' };
        const [sumRes, pbp1Res] = await Promise.all([
          fetch(ESPN_SUMMARY_URL(seriesId, id), { headers }),
          fetch(ESPN_PLAYBYPLAY_URL(seriesId, id, 1), { headers })
        ]);
        if (sumRes.ok) {
          const sumJson = await sumRes.json();
          let pbpItems = [];
          if (pbp1Res.ok) {
            const pbp1 = await pbp1Res.json();
            const pageCount = Number(pbp1?.commentary?.pageCount || 1);
            if (pageCount <= 1) {
              pbpItems = Array.isArray(pbp1?.commentary?.items) ? pbp1.commentary.items : [];
            } else {
              const pagesToFetch = pageCount > 2 ? [pageCount - 1, pageCount] : [pageCount];
              const extraPages = await Promise.all(
                pagesToFetch.map((p) =>
                  fetch(ESPN_PLAYBYPLAY_URL(seriesId, id, p), { headers })
                    .then((r) => (r.ok ? r.json() : null))
                    .catch(() => null)
                )
              );
              const merged = pageCount === 2 && Array.isArray(pbp1?.commentary?.items) ? [...pbp1.commentary.items] : [];
              for (const pg of extraPages) {
                if (Array.isArray(pg?.commentary?.items)) merged.push(...pg.commentary.items);
              }
              pbpItems = merged;
            }
          }
          const parsed = parseEspnSummaryDetail(id, sumJson, pbpItems);
          return await finalizeDetail(id, parsed, { summaryJson: sumJson, cached, now });
        }
      }
    } catch {
      // Fall through to RSS fallback
    }

    metrics.rssFallbacks += 1;
    const list = await getWorldMatches({ forceRefresh });
    const item = (list.matches || []).find((m) => String(m.id) === id);
    if (item) {
      const fallback = buildRssFallbackDetail(item);
      return await finalizeDetail(id, fallback, { cached, now });
    }

    if (cached?.data) return cached.data;
    throw new Error(`Match ${id} not found`);
  }

  function getMetrics() {
    return { ...metrics, cachedMatches: detailCache.size };
  }

  return {
    getWorldMatches,
    getMatchDetail,
    getCachedDetail,
    getMetrics,
    setDb(nextDb) {
      dbRef = nextDb;
    }
  };
}

/**
 * Single shared low-latency poller (reverse-engineered fast scoring pattern):
 *  - One upstream conditional poll (ETag/304) serves ALL connected fans (no thundering herd)
 *  - Computes compact delta (runDiff, wicketDiff, ballEvent) on every new delivery
 *  - Pushes immediately over WebSocket / Pub/Sub in <15ms — beating delayed TV telecasts
 */
export function createLiveStreamPoller({ worldMatchesService, wsHub, intervalMs = 2500 }) {
  let timer = null;
  let running = false;
  let inFlight = false;
  let pushes = 0;
  let lastPushLatencyMs = null;
  const lastByMatch = new Map();

  async function pollOnce() {
    if (inFlight) return;
    const watchedIds = wsHub?.getWatchedRealIds?.() || [];
    if (watchedIds.length === 0) return;

    inFlight = true;
    try {
      await Promise.all(
        watchedIds.map(async (realId) => {
          try {
            const t0 = Date.now();
            const prev = lastByMatch.get(realId) || null;
            const detail = await worldMatchesService.getMatchDetail(realId, { forceRefresh: false });
            const delta = computeMatchDelta(prev, detail);
            if (!prev || delta.changed) {
              lastByMatch.set(realId, detail);
              if (prev) {
                pushes += 1;
                lastPushLatencyMs = Date.now() - t0;
                wsHub.broadcast(`real:${realId}`, {
                  type: 'real_match_update',
                  matchId: realId,
                  emittedAt: Date.now(),
                  delta,
                  match: detail
                });
              }
            }
          } catch {
            // Keep silent on transient upstream hiccup
          }
        })
      );
    } finally {
      inFlight = false;
    }
  }

  return {
    start() {
      if (running) return;
      running = true;
      timer = setInterval(pollOnce, intervalMs);
      timer.unref?.();
    },
    stop() {
      if (timer) clearInterval(timer);
      timer = null;
      running = false;
    },
    getStatus() {
      return {
        running,
        intervalMs,
        pushes,
        lastPushLatencyMs,
        watchedMatchIds: wsHub?.getWatchedRealIds?.() || [],
        feedMetrics: worldMatchesService.getMetrics()
      };
    }
  };
}
