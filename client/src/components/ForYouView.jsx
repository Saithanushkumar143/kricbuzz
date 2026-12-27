import React, { useMemo } from 'react';
import { Bell, Compass, Sliders, Trophy } from 'lucide-react';
import TeamLogo from './TeamLogo.jsx';
import SeriesLogo from './SeriesLogo.jsx';
import { resolveTeamLogoUrl } from '../teamLogos.js';
import { getForYouRecommendations } from '../viewerPreferences.js';

function collectSeriesLogos(items = [], baseLogos = []) {
  const combined = [...(Array.isArray(baseLogos) ? baseLogos : [])];
  for (const m of items) {
    if (Array.isArray(m?.seriesFallbackLogos)) combined.push(...m.seriesFallbackLogos);
    if (Array.isArray(m?.teamInfo)) {
      for (const t of m.teamInfo) combined.push(resolveTeamLogoUrl(t));
    }
  }
  return Array.from(new Set(combined.map((u) => (typeof u === 'string' ? u.trim() : '')).filter(Boolean))).slice(0, 2);
}

function resolveMatchTeams(raw) {
  const parts = String(raw.title || '').split(/\s+v(?:s)?\.?\s+/i);
  const parseTeam = (side, info) => {
    const clean = (side || '').trim();
    const isBatting = clean.includes('*');
    const scoreMatch = clean.match(/(\d+\/\d+|\b\d+(?=\s*\*))/);
    const parsedScore = scoreMatch ? scoreMatch[1].replace('/', '-') : '';
    const parsedName = clean
      .replace(/(\d+\/\d+|\b\d+\s*\*)/g, '')
      .replace(/\*/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    const words = parsedName.replace(/[^a-zA-Z\s]/g, '').split(/\s+/).filter(Boolean);
    const parsedShort =
      words.length === 0
        ? 'TM'
        : words.length === 1
        ? words[0].slice(0, 3).toUpperCase()
        : words.slice(0, 3).map((w) => w[0]).join('').toUpperCase();
    return {
      name: info?.name || parsedName || 'Team',
      short: String(info?.short || parsedShort).toUpperCase(),
      logoUrl: info?.logoUrl || '',
      score: info?.score || parsedScore || '',
      overs: info?.overs || '',
      isBatting: info?.isBatting ?? isBatting
    };
  };
  return {
    teamA: parseTeam(parts[0] || '', raw.teamInfo?.[0]),
    teamB: parseTeam(parts[1] || '', raw.teamInfo?.[1])
  };
}

function buildSeriesBadge(seriesName, seriesAbbr) {
  const abbr = String(seriesAbbr || '').trim();
  if (abbr && abbr.length <= 4 && !/\s/.test(abbr)) return abbr.toUpperCase();
  const words = String(seriesName || '')
    .replace(/\b(20\d{2}([/-]\d{2,4})?|tour|of|the|women|cup|trophy|league|cricket|series)\b/gi, ' ')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length >= 2) return words.slice(0, 3).map((w) => w[0]).join('').toUpperCase();
  return (words[0] || String(seriesName || 'SR')).slice(0, 3).toUpperCase();
}

export default function ForYouView({
  worldData,
  viewerState,
  searchQuery,
  pushAlerts,
  onSelectRealMatch,
  onOpenProfile,
  onOpenMatches
}) {
  const recs = useMemo(
    () => getForYouRecommendations(worldData?.matches || [], viewerState),
    [worldData, viewerState]
  );

  const filteredMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return recs.recommendedMatches;
    return recs.recommendedMatches.filter((m) =>
      `${m.title} ${m.series || ''} ${m.status || ''}`.toLowerCase().includes(q)
    );
  }, [recs.recommendedMatches, searchQuery]);

  const filteredSeries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return recs.recommendedSeries;
    return recs.recommendedSeries.filter((s) =>
      `${s.name} ${s.items.map((i) => i.title).join(' ')}`.toLowerCase().includes(q)
    );
  }, [recs.recommendedSeries, searchQuery]);

  const topMatches = useMemo(() => {
    if (recs.hasSignals && filteredMatches.length > 0) {
      return filteredMatches;
    }
    const q = searchQuery.trim().toLowerCase();
    const all = (worldData?.matches || []).filter((m) =>
      !q || `${m.title} ${m.series || ''} ${m.status || ''}`.toLowerCase().includes(q)
    );
    const rank = { live: 0, upcoming: 1, result: 2 };
    return [...all]
      .sort((a, b) => (rank[a.state] ?? 3) - (rank[b.state] ?? 3))
      .slice(0, 8);
  }, [recs.hasSignals, filteredMatches, worldData?.matches, searchQuery]);

  const recentlyOpenedMatches = useMemo(() => {
    const recent = viewerState?.recentMatches || [];
    if (recent.length === 0) return [];
    const byId = new Map((worldData?.matches || []).map((m) => [String(m.id), m]));
    const q = searchQuery.trim().toLowerCase();
    return recent
      .map((entry) => {
        const liveMatch = byId.get(String(entry.id));
        const base = liveMatch || {
          id: entry.id,
          title: entry.title || 'Cricket Match',
          series: entry.series || 'Cricket',
          format: entry.format || 'Live',
          state: 'live',
          status: 'Tap to resume match',
          teamInfo: []
        };
        return { ...base, _recentlyOpened: true };
      })
      .filter((m) => !q || `${m.title} ${m.series || ''} ${m.status || ''}`.toLowerCase().includes(q));
  }, [viewerState?.recentMatches, worldData?.matches, searchQuery]);

  const renderMatchCard = (raw, keyPrefix, badgeText = '') => {
    const { teamA, teamB } = resolveMatchTeams(raw);
    const isLive = raw.state === 'live';
    const latest = raw.latestBall;
    const pill = badgeText || raw.reasons?.[0] || '';
    return (
      <button
        key={`${keyPrefix}-${raw.id}`}
        type="button"
        className="crex-match-card"
        onClick={() => onSelectRealMatch(raw.id)}
      >
        <div className="mc-top-row">
          <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {raw.series || raw.format}
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
            {pill && <span className="foryou-reason-pill">{pill}</span>}
            <Bell
              size={15}
              color={pushAlerts?.enabled ? 'var(--sky)' : 'var(--text-muted)'}
              aria-hidden="true"
            />
          </span>
        </div>

        <div className="mc-body">
          <div className="mc-teams">
            <div className="mc-team-row">
              <span className="mc-team-id" title={teamA.name}>
                <TeamLogo logoUrl={teamA.logoUrl} name={teamA.name} short={teamA.short} size={28} />
                <span className={`mc-team-name ${teamA.isBatting ? 'active' : ''}`}>{teamA.short}</span>
              </span>
              {teamA.score ? (
                <span className="mc-score-group tabular">
                  <span className={`mc-score ${teamA.isBatting && isLive ? 'live-num' : ''}`}>{teamA.score}</span>
                  {teamA.overs && <span className="mc-overs">{teamA.overs}</span>}
                </span>
              ) : (
                <span className="mc-yet">Yet to bat</span>
              )}
            </div>

            <div className="mc-team-row">
              <span className="mc-team-id" title={teamB.name}>
                <TeamLogo logoUrl={teamB.logoUrl} name={teamB.name} short={teamB.short} size={28} />
                <span className={`mc-team-name ${teamB.isBatting ? 'active' : ''}`}>{teamB.short}</span>
              </span>
              {teamB.score ? (
                <span className="mc-score-group tabular">
                  <span className={`mc-score ${teamB.isBatting && isLive ? 'live-num' : ''}`}>{teamB.score}</span>
                  {teamB.overs && <span className="mc-overs">{teamB.overs}</span>}
                </span>
              ) : (
                <span className="mc-yet">Yet to bat</span>
              )}
            </div>
          </div>

          <div className="mc-status-col">
            {isLive ? (
              latest ? (
                <span className="mc-live-event">
                  <span className={`mc-ball-pill ${latest.kind || 'run'}`}>{latest.label}</span>
                  <span className="mc-ball-sub">
                    <span className="crex-live-dot" aria-hidden="true" />
                    {latest.event || 'Ball'}
                  </span>
                </span>
              ) : (
                <span className="crex-live-text">
                  <span className="crex-live-dot" aria-hidden="true" /> Live
                </span>
              )
            ) : raw.state === 'result' ? (
              <span className="mc-result-big">Result</span>
            ) : (
              <span className="mc-result-sub">Upcoming</span>
            )}
          </div>
        </div>

        <div className="mc-footer">{raw.status}</div>
      </button>
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Compass size={18} color="var(--sky)" aria-hidden="true" />
          <h2 style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: '1.15rem', fontWeight: 700 }}>
            For You
          </h2>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {recs.enabled && topMatches.length > 0 && (
            <span className="source-badge tabular" role="status">
              {topMatches.length} {topMatches.length === 1 ? 'match' : 'matches'}
            </span>
          )}
          <button type="button" className="btn-secondary" onClick={onOpenProfile}>
            <Sliders size={13} aria-hidden="true" />
            Tune in Profile
          </button>
        </div>
      </div>

      {!recs.enabled ? (
        <section className="panel">
          <div className="state-box" style={{ padding: '28px 16px' }}>
            <Compass size={24} color="var(--text-dim)" aria-hidden="true" />
            <strong>Personalized recommendations are paused</strong>
            <span>Turn them back on in your Profile tab to see your tailored series and matches here.</span>
            <button type="button" className="btn-primary" style={{ marginTop: 4 }} onClick={onOpenProfile}>
              Open Profile settings
            </button>
          </div>
        </section>
      ) : (
        <>
          <section aria-label={recs.hasSignals && filteredMatches.length > 0 ? 'Recommended matches' : 'Live & featured matches'}>
            <div className="foryou-section-label">
              {recs.hasSignals && filteredMatches.length > 0 ? 'Matches for you' : 'Live & featured matches'}
            </div>
            {topMatches.length === 0 ? (
              <div className="panel">
                <div className="state-box" role="status">
                  <span>
                    {searchQuery.trim()
                      ? `No matches found for "${searchQuery.trim()}".`
                      : 'Loading live matches...'}
                  </span>
                  <button type="button" className="btn-secondary" onClick={onOpenMatches}>
                    Browse Matches
                  </button>
                </div>
              </div>
            ) : (
              <div className="match-cards-grid">
                {topMatches.map((raw) => renderMatchCard(raw, 'foryou'))}
              </div>
            )}
          </section>

          {recentlyOpenedMatches.length > 0 && (
            <section aria-label="Recently opened matches">
              <div className="foryou-section-label">Recently opened</div>
              <div className="match-cards-grid">
                {recentlyOpenedMatches.map((raw) => renderMatchCard(raw, 'recent', 'Recently opened'))}
              </div>
            </section>
          )}

          {filteredSeries.length > 0 && (
            <section aria-label="Recommended series">
              <div className="foryou-section-label">Recommended series</div>
              <div className="foryou-series-strip">
                {filteredSeries.map((grp) => {
                  const fallbackLogos = collectSeriesLogos(grp.items, grp.fallbackLogos);
                  const badge = buildSeriesBadge(grp.name, grp.seriesAbbr);
                  return (
                    <button
                      key={grp.name}
                      type="button"
                      className="foryou-series-card"
                      onClick={() => grp.items[0] && onSelectRealMatch(grp.items[0].id)}
                    >
                      <SeriesLogo
                        logoUrl={grp.logoUrl}
                        fallbackLogos={fallbackLogos}
                        name={grp.name}
                        short={badge}
                        size={30}
                      />
                      <div className="foryou-series-meta">
                        <span className="foryou-series-name">{grp.name}</span>
                        <span className="foryou-series-reason">
                          {grp.reasons[0] || `${grp.items.length} matches`}
                        </span>
                      </div>
                      {grp.liveCount > 0 && (
                        <span className="live-chip">
                          <span className="dot" aria-hidden="true" /> Live
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
