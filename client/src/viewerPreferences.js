const STORAGE_PREFIX = 'krikbuzz_viewer_prefs_v1:';

export function getViewerStorageKey(user) {
  const id = user?.email ? String(user.email).trim().toLowerCase() : 'guest';
  return `${STORAGE_PREFIX}${id}`;
}

export function createEmptyViewerState() {
  return {
    seriesViews: {},
    formatViews: {},
    teamViews: {},
    recentMatches: [],
    settings: {
      enabled: true,
      preferredSeries: [],
      preferredFormats: []
    }
  };
}

export function loadViewerState(storageKey) {
  if (typeof localStorage === 'undefined') return createEmptyViewerState();
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return createEmptyViewerState();
    const parsed = JSON.parse(raw);
    const base = createEmptyViewerState();
    return {
      seriesViews: parsed?.seriesViews && typeof parsed.seriesViews === 'object' ? parsed.seriesViews : {},
      formatViews: parsed?.formatViews && typeof parsed.formatViews === 'object' ? parsed.formatViews : {},
      teamViews: parsed?.teamViews && typeof parsed.teamViews === 'object' ? parsed.teamViews : {},
      recentMatches: Array.isArray(parsed?.recentMatches) ? parsed.recentMatches.slice(0, 25) : [],
      settings: {
        enabled: parsed?.settings?.enabled !== false,
        preferredSeries: Array.isArray(parsed?.settings?.preferredSeries) ? parsed.settings.preferredSeries : [],
        preferredFormats: Array.isArray(parsed?.settings?.preferredFormats) ? parsed.settings.preferredFormats : []
      }
    };
  } catch {
    return createEmptyViewerState();
  }
}

export function saveViewerState(storageKey, state) {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(storageKey, JSON.stringify(state));
  } catch {
    /* ignore storage quota errors */
  }
}

export function applyMatchViewToState(prevState, match) {
  if (!match) return prevState;
  const now = Date.now();
  const base = prevState || createEmptyViewerState();
  const seriesName = String(match.series || match.seriesName || '').trim();
  const format = String(match.format || '').trim();
  const teams = (match.teamInfo || [])
    .map((t) => String(t?.name || '').trim())
    .filter(Boolean);

  const nextSeriesViews = { ...base.seriesViews };
  if (seriesName) {
    const existing = nextSeriesViews[seriesName] || { count: 0, lastViewedAt: 0, format: '', teams: [] };
    const mergedTeams = Array.from(new Set([...(existing.teams || []), ...teams])).slice(0, 12);
    nextSeriesViews[seriesName] = {
      count: Number(existing.count || 0) + 1,
      lastViewedAt: now,
      format: format || existing.format || '',
      teams: mergedTeams
    };
  }

  const nextFormatViews = { ...base.formatViews };
  if (format) {
    nextFormatViews[format] = Number(nextFormatViews[format] || 0) + 1;
  }

  const nextTeamViews = { ...base.teamViews };
  for (const t of teams) {
    nextTeamViews[t] = Number(nextTeamViews[t] || 0) + 1;
  }

  const matchId = String(match.id || match.matchId || '').trim();
  const nextRecent = matchId
    ? [
        { id: matchId, series: seriesName, format, title: match.title || '', viewedAt: now },
        ...(base.recentMatches || []).filter((r) => r.id !== matchId)
      ].slice(0, 25)
    : base.recentMatches || [];

  return {
    ...base,
    seriesViews: nextSeriesViews,
    formatViews: nextFormatViews,
    teamViews: nextTeamViews,
    recentMatches: nextRecent
  };
}

export function analyzeViewerPatterns(state) {
  const s = state || createEmptyViewerState();
  const seriesEntries = Object.entries(s.seriesViews || {})
    .map(([series, info]) => ({
      series,
      count: Number(info?.count || 0),
      lastViewedAt: Number(info?.lastViewedAt || 0),
      format: info?.format || '',
      teams: Array.isArray(info?.teams) ? info.teams : []
    }))
    .filter((x) => x.count > 0)
    .sort((a, b) => b.count - a.count || b.lastViewedAt - a.lastViewedAt);

  const totalSeriesViews = seriesEntries.reduce((acc, x) => acc + x.count, 0);
  const topSeries = seriesEntries.map((x) => ({
    ...x,
    sharePct: totalSeriesViews > 0 ? Math.round((x.count / totalSeriesViews) * 100) : 0
  }));

  const formatEntries = Object.entries(s.formatViews || {})
    .map(([format, count]) => ({ format, count: Number(count || 0) }))
    .filter((x) => x.count > 0)
    .sort((a, b) => b.count - a.count);
  const totalFormatViews = formatEntries.reduce((acc, x) => acc + x.count, 0);
  const topFormats = formatEntries.map((x) => ({
    ...x,
    sharePct: totalFormatViews > 0 ? Math.round((x.count / totalFormatViews) * 100) : 0
  }));

  const topTeams = Object.entries(s.teamViews || {})
    .map(([team, count]) => ({ team, count: Number(count || 0) }))
    .filter((x) => x.count > 0)
    .sort((a, b) => b.count - a.count);

  return {
    totalViews: totalSeriesViews || totalFormatViews,
    topSeries,
    topFormats,
    topTeams,
    favoriteSeries: topSeries[0]?.series || '',
    favoriteFormat: topFormats[0]?.format || '',
    favoriteTeam: topTeams[0]?.team || ''
  };
}

export function getForYouRecommendations(matches = [], state) {
  const s = state || createEmptyViewerState();
  const settings = s.settings || { enabled: true, preferredSeries: [], preferredFormats: [] };
  const patterns = analyzeViewerPatterns(s);
  const preferredSeriesSet = new Set((settings.preferredSeries || []).map((x) => String(x).toLowerCase()));
  const preferredFormatSet = new Set((settings.preferredFormats || []).map((x) => String(x).toLowerCase()));

  const hasSignals =
    patterns.totalViews > 0 || preferredSeriesSet.size > 0 || preferredFormatSet.size > 0;

  if (!settings.enabled || !hasSignals) {
    return {
      enabled: Boolean(settings.enabled),
      hasSignals,
      patterns,
      recommendedMatches: [],
      recommendedSeries: []
    };
  }

  const scoredMatches = [];
  for (const m of matches || []) {
    const series = String(m.series || '').trim();
    const seriesLower = series.toLowerCase();
    const format = String(m.format || '').trim();
    const formatLower = format.toLowerCase();
    const teams = (m.teamInfo || []).map((t) => String(t?.name || '').trim()).filter(Boolean);

    let score = 0;
    const reasons = [];

    if (series && preferredSeriesSet.has(seriesLower)) {
      score += 50;
      reasons.push('Pinned series');
    }

    const sv = series ? s.seriesViews?.[series] : null;
    if (sv?.count > 0) {
      score += Math.min(45, sv.count * 15);
      reasons.push(`Watched ${sv.count} ${sv.count === 1 ? 'time' : 'times'}`);
    }

    if (format && preferredFormatSet.has(formatLower)) {
      score += 25;
      reasons.push(`${format} preference`);
    } else if (format && s.formatViews?.[format] > 0) {
      score += Math.min(18, s.formatViews[format] * 6);
      if (reasons.length === 0) reasons.push(`You watch ${format}`);
    }

    for (const tName of teams) {
      const tc = s.teamViews?.[tName] || 0;
      if (tc > 0) {
        score += Math.min(20, tc * 7);
        if (!reasons.some((r) => r.includes(tName))) {
          reasons.push(`Follows ${tName}`);
        }
      }
    }

    if (score <= 0) continue;
    if (m.state === 'live') score += 4;

    scoredMatches.push({
      ...m,
      _recScore: score,
      reasons: reasons.slice(0, 2)
    });
  }

  scoredMatches.sort((a, b) => b._recScore - a._recScore || (a.state === 'live' ? -1 : 1));

  const seriesMap = new Map();
  for (const m of scoredMatches) {
    const key = m.series || 'Live Cricket';
    if (!seriesMap.has(key)) {
      seriesMap.set(key, {
        name: key,
        seriesAbbr: m.seriesAbbr || '',
        logoUrl: m.seriesLogoUrl || '',
        fallbackLogos: m.seriesFallbackLogos || (m.teamInfo || []).map((t) => t.logoUrl).filter(Boolean),
        topScore: m._recScore,
        reasons: m.reasons,
        liveCount: 0,
        items: []
      });
    }
    const g = seriesMap.get(key);
    if (m.state === 'live') g.liveCount += 1;
    g.items.push(m);
  }

  const recommendedSeries = Array.from(seriesMap.values()).sort(
    (a, b) => b.topScore - a.topScore || b.liveCount - a.liveCount
  );

  return {
    enabled: true,
    hasSignals: true,
    patterns,
    recommendedMatches: scoredMatches,
    recommendedSeries
  };
}
