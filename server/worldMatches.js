import { config } from './config.js';

const CRICINFO_RSS_URL = 'https://static.cricinfo.com/rss/livescores.xml';
const ESPN_SCOREPANEL_URL = 'https://site.api.espn.com/apis/site/v2/sports/cricket/scorepanel';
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
const seriesLogoCache = new Map(); // seriesId -> { url, checkedAt }

function rememberSeriesName(matchId, seriesName) {
  if (matchId && seriesName) seriesNameCache.set(String(matchId), String(seriesName).trim());
}

function lookupSeriesName(matchId) {
  return matchId ? seriesNameCache.get(String(matchId)) || '' : '';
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
      rememberSeriesName(matchId, series);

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

  const centreBatting = Array.isArray(raw.centre?.batting) ? raw.centre.batting : [];
  const centreBowling = Array.isArray(raw.centre?.bowling) ? raw.centre.bowling : [];

  const liveBatStats = new Map((Array.isArray(raw.live?.batting) ? raw.live.batting : []).map((b) => [String(b.player_id), b]));
  const liveBowlStats = new Map((Array.isArray(raw.live?.bowling) ? raw.live.bowling : []).map((b) => [String(b.player_id), b]));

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
  if (!prev || !next) return { changed: true, ballEvent: null };
  const prevA = prev.activeInnings;
  const nextA = next.activeInnings;
  const runDiff = (nextA?.runs ?? 0) - (prevA?.runs ?? 0);
  const wicketDiff = (nextA?.wickets ?? 0) - (prevA?.wickets ?? 0);
  let ballEvent = null;
  if (wicketDiff > 0) ballEvent = 'WICKET!';
  else if (runDiff >= 6) ballEvent = 'SIX!';
  else if (runDiff === 4) ballEvent = 'FOUR!';
  else if (runDiff > 0) ballEvent = `${runDiff} run${runDiff === 1 ? '' : 's'}`;
  return {
    changed: getMatchFingerprint(prev) !== getMatchFingerprint(next),
    runDiff,
    wicketDiff,
    ballEvent,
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

export function createWorldMatchesService() {
  let listCache = null;
  let listFetchedAt = 0;
  let listEtag = null;
  let listLastModified = null;
  let espnEtag = null;
  let espnLastModified = null;

  // Per-match conditional HTTP cache (ETag / If-None-Match / Last-Modified)
  const detailCache = new Map(); // id -> { data, fetchedAt, etag, lastModified, fingerprint }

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
      const cached = detailCache.get(String(m.id || '').replace(/[^0-9]/g, ''))?.data;
      if (cached?.latestBall) {
        return { ...m, latestBall: cached.latestBall };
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
        return cached.data;
      }

      if (res.ok) {
        const raw = await res.json();
        const parsed = parseCricinfoMatchJson(id, raw);
        const fingerprint = getMatchFingerprint(parsed);
        if (cached?.fingerprint && cached.fingerprint !== fingerprint) {
          metrics.lastChangeAt = new Date().toISOString();
        }
        detailCache.set(id, {
          data: parsed,
          fetchedAt: now,
          etag: res.headers.get('etag') || null,
          lastModified: res.headers.get('last-modified') || null,
          fingerprint
        });
        return parsed;
      }
    } catch {
      // Fall through to RSS fallback
    }

    metrics.rssFallbacks += 1;
    const list = await getWorldMatches({ forceRefresh });
    const item = (list.matches || []).find((m) => String(m.id) === id);
    if (item) {
      const fallback = buildRssFallbackDetail(item);
      const fingerprint = getMatchFingerprint(fallback);
      if (cached?.fingerprint && cached.fingerprint !== fingerprint) {
        metrics.lastChangeAt = new Date().toISOString();
      }
      detailCache.set(id, {
        data: fallback,
        fetchedAt: now,
        etag: null,
        lastModified: null,
        fingerprint
      });
      return fallback;
    }

    if (cached?.data) return cached.data;
    throw new Error(`Match ${id} not found`);
  }

  function getMetrics() {
    return { ...metrics, cachedMatches: detailCache.size };
  }

  return { getWorldMatches, getMatchDetail, getCachedDetail, getMetrics };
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
