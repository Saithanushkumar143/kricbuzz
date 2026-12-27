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

  const recentOpenedMatches = useMemo(() => {
    const recent = Array.isArray(viewerState?.recentMatches) ? viewerState.recentMatches : [];
    if (recent.length === 0) return [];
    const byId = new Map((worldData?.matches || []).map((m) => [String(m.id), m]));
    const q = searchQuery.trim().toLowerCase();
    return recent
      .slice(0, 6)
      .map((r) => {
        const liveMatch = byId.get(String(r.id));
        if (liveMatch) return { ...liveMatch, _recentViewedAt: r.viewedAt };
        return {
          id: String(r.id),
          title: r.title || 'Cricket Match',
          series: r.series || '',
          format: r.format || 'Live',
          state: 'live',
          status: 'Tap to resume match',
          _recentViewedAt: r.viewedAt
        };
      })
      .filter((m) => !q || `${m.title} ${m.series || ''} ${m.status || ''}`.toLowerCase().includes(q));
  }, [viewerState?.recentMatches, worldData?.matches, searchQuery]);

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
          {recs.enabled && recs.hasSignals && (
            <span className="source-badge tabular" role="status">
              {filteredMatches.length} {filteredMatches.length === 1 ? 'match' : 'matches'}
            </span>
          )}
          <button type="button" className="btn-secondary" onClick={onOpenProfile}>
            <Sliders size={13} aria-hidden="true" />
            Tune in Profile
          </button>
        </div>
      </div>

      {recentOpenedMatches.length > 0 && (
        <section aria-label="Recently opened matches">
          <div className="foryou-section-label">Recently opened</div>
          <div className="foryou-series-strip">
            {recentOpenedMatches.map((m) => {
              const isLive = m.state === 'live';
              const isResult = m.state === 'result';
              return (
                <button
                  key={`recent-${m.id}`}
                  type="button"
                  className="foryou-series-card"
                  onClick={() => onSelectRealMatch(m.id)}
                >
                  <div className="foryou-series-meta">
                    <span className="foryou-series-name">{m.title}</span>
                    <span className="foryou-series-reason">
                      {m.series ? `${m.series} · ` : ''}
                      {m.status || m.format}
                    </span>
                  </div>
                  {isLive ? (
                    <span className="live-chip">
                      <span className="dot" aria-hidden="true" /> Live
                    </span>
                  ) : isResult ? (
                    <span className="source-badge">Result</span>
                  ) : (
                    <span className="source-badge">{m.format || 'Match'}</span>
                  )}
                </button>
              );
            })}
          </div>
        </section>
      )}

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
      ) : !recs.hasSignals ? (
        <section className="panel">
          <div className="state-box" style={{ padding: '28px 16px' }}>
            <Trophy size={24} color="var(--cream)" aria-hidden="true" />
            <strong>Your For You feed is ready to learn</strong>
            <span>
              Watch a match or pin your favorite series and formats in Profile to build an isolated feed just for you.
            </span>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center', marginTop: 4 }}>
              <button type="button" className="btn-primary" onClick={onOpenProfile}>
                Pick series in Profile
              </button>
              <button type="button" className="btn-secondary" onClick={onOpenMatches}>
                Browse Matches
              </button>
            </div>
          </div>
        </section>
      ) : filteredMatches.length === 0 ? (
        <section className="panel">
          <div className="state-box" role="status">
            <span>
              {searchQuery.trim()
                ? `No recommended matches found for "${searchQuery.trim()}".`
                : 'None of your preferred series have active matches right now.'}
            </span>
            <button type="button" className="btn-secondary" onClick={onOpenProfile}>
              Adjust preferences
            </button>
          </div>
        </section>
      ) : (
        <>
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

          <section aria-label="Recommended matches">
            <div className="foryou-section-label">Recommended matches</div>
            <div className="match-cards-grid">
              {filteredMatches.map((raw) => {
                const { teamA, teamB } = resolveMatchTeams(raw);
                const isLive = raw.state === 'live';
                const latest = raw.latestBall;
                return (
                  <button
                    key={`foryou-${raw.id}`}
                    type="button"
                    className="crex-match-card"
                    onClick={() => onSelectRealMatch(raw.id)}
                  >
                    <div className="mc-top-row">
                      <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {raw.series || raw.format}
                      </span>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                        {raw.reasons?.[0] && (
                          <span className="foryou-reason-pill">{raw.reasons[0]}</span>
                        )}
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
                              <span className={`mc-score ${teamA.isBatting && isLive ? 'live-num' : ''}`}>
                                {teamA.score}
                              </span>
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
                              <span className={`mc-score ${teamB.isBatting && isLive ? 'live-num' : ''}`}>
                                {teamB.score}
                              </span>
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
              })}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
