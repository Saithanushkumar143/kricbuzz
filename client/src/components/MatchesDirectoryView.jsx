import React, { useMemo, useState } from 'react';
import { Bell, ChevronDown, ChevronUp, RefreshCw } from 'lucide-react';
import { resolveTeamLogoUrl } from '../teamLogos.js';
import TeamLogo from './TeamLogo.jsx';
import SeriesLogo from './SeriesLogo.jsx';

function collectFallbackLogos(m) {
  const combined = [
    ...(Array.isArray(m?.seriesFallbackLogos) ? m.seriesFallbackLogos : []),
    ...(Array.isArray(m?.teamInfo) ? m.teamInfo.map((t) => resolveTeamLogoUrl(t)) : [])
  ]
    .map((u) => (typeof u === 'string' ? u.trim() : ''))
    .filter(Boolean);
  return Array.from(new Set(combined)).slice(0, 2);
}

function parseRssScoreLine(title, teamInfo = []) {
  const parts = String(title || '').split(/\s+v(?:s)?\.?\s+/i);
  const parseTeam = (raw, info) => {
    const clean = (raw || '').trim();
    const isBatting = clean.includes('*');
    const scoreMatch = clean.match(/(\d+\/\d+|\b\d+(?=\s*\*))/);
    const score = scoreMatch ? scoreMatch[1].replace('/', '-') : '';
    const name = clean
      .replace(/(\d+\/\d+|\b\d+\s*\*)/g, '')
      .replace(/\*/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    const words = name.replace(/[^a-zA-Z\s]/g, '').split(/\s+/).filter(Boolean);
    const short =
      info?.short ||
      (words.length === 0
        ? 'TM'
        : words.length === 1
        ? words[0].slice(0, 3).toUpperCase()
        : words.slice(0, 3).map((w) => w[0]).join('').toUpperCase());
    return {
      name: name || info?.name || 'Team',
      short,
      logoUrl: info?.logoUrl || '',
      score,
      isBatting
    };
  };
  return {
    teamA: parseTeam(parts[0] || '', teamInfo[0]),
    teamB: parseTeam(parts[1] || '', teamInfo[1])
  };
}

function buildSeriesBadge(seriesName, seriesAbbr) {
  const abbr = String(seriesAbbr || '').trim();
  if (abbr && abbr.length <= 4 && !/\s/.test(abbr)) return abbr.toUpperCase();
  const clean = String(seriesName || '')
    .replace(/\b(20\d{2}([/-]\d{2,4})?|tour|of|the|women|cup|trophy|league|cricket|series|silver|match)\b/gi, ' ')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .trim();
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length >= 2) return words.slice(0, 3).map((w) => w[0]).join('').toUpperCase();
  return (words[0] || String(seriesName || 'SR')).slice(0, 3).toUpperCase();
}

function getBallPillClass(kind) {
  if (kind === 'wicket') return 'mc-ball-pill wicket';
  if (kind === 'six') return 'mc-ball-pill six';
  if (kind === 'four') return 'mc-ball-pill four';
  if (kind === 'wide' || kind === 'noball' || kind === 'legbye' || kind === 'bye') return 'mc-ball-pill extra';
  if (kind === 'dot') return 'mc-ball-pill dot';
  return 'mc-ball-pill run';
}

function formatTeamShort(short, name) {
  const s = String(short || '').trim();
  if (s) return s.toUpperCase();
  const words = String(name || 'Team').replace(/[^a-zA-Z\s]/g, '').split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'TM';
  if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
  return words.slice(0, 3).map((w) => w[0]).join('').toUpperCase();
}

function classifySeries(match) {
  const label = match.series || 'Live Cricket';
  const s = label.toLowerCase();
  const avatar = buildSeriesBadge(label, match.seriesAbbr);
  if (/\btour of\b|\binternational\b|\bwomen tour\b|\bworld cup\b|\bchampions trophy\b|\basia cup\b/.test(s)) {
    return { key: 'intl', label, avatar, cls: '' };
  }
  if (/\bbig bash\b|\bpremier league\b|\bispl\b|\bipl\b|\bpsl\b|\bsa20\b|\bilt20\b|\bcpl\b|\bt20 cup\b|\btrophy t20\b|\bsuper smash\b|\bfranchise\b|\bwomen'?s twenty20\b/.test(s)) {
    return { key: 'bbl', label, avatar, cls: 'bbl' };
  }
  return { key: 'dom', label, avatar, cls: 'dom' };
}

export default function MatchesDirectoryView({
  worldData,
  worldLoading,
  activeTab,
  searchQuery,
  onSelectRealMatch,
  onRefresh,
  pushAlerts
}) {
  const [collapsed, setCollapsed] = useState({});

  const groups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const real = worldData?.matches || [];

    const filteredReal = real.filter((m) => {
      if (q && !`${m.title} ${m.status} ${m.series || ''}`.toLowerCase().includes(q)) return false;
      if (activeTab === 'live') return m.state === 'live';
      if (activeTab === 'upcoming') return m.state === 'upcoming';
      if (activeTab === 'finished') return m.state === 'result';
      return true;
    });

    const map = new Map();
    for (const m of filteredReal) {
      const cat = classifySeries(m);
      if (!map.has(cat.label)) {
        map.set(cat.label, {
          ...cat,
          logoUrl: m.seriesLogoUrl || '',
          fallbackLogos: collectFallbackLogos(m),
          items: []
        });
      }
      const g = map.get(cat.label);
      if (!g.logoUrl && m.seriesLogoUrl) g.logoUrl = m.seriesLogoUrl;
      const nextLogos = collectFallbackLogos(m);
      if (g.fallbackLogos.length < 2 && nextLogos.length > 0) {
        g.fallbackLogos = Array.from(new Set([...g.fallbackLogos, ...nextLogos])).slice(0, 2);
      }
      g.items.push(m);
    }

    const order = { intl: 0, bbl: 1, t10: 2, dom: 3 };
    return Array.from(map.values()).sort((a, b) => (order[a.key] ?? 9) - (order[b.key] ?? 9));
  }, [worldData, activeTab, searchQuery]);

  if (worldLoading && groups.length === 0) {
    return (
      <div className="state-box" role="status">
        <div className="spinner" aria-hidden="true" />
        <span>Loading live matches...</span>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {worldData?.liveConnected && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 2px', gap: 10, flexWrap: 'wrap' }}>
          <div
            role="status"
            style={{ display: 'inline-flex', alignItems: 'center', gap: 10, fontSize: '0.78rem', color: 'var(--text-muted)', fontWeight: 600 }}
          >
            <span>Live scores</span>
            <span className="tabular" style={{ color: 'var(--text-soft)' }}>
              {worldData.matches.length} {worldData.matches.length === 1 ? 'match' : 'matches'}
            </span>
          </div>
          <button
            type="button"
            className="btn-secondary"
            style={{ minHeight: 34, fontSize: '0.76rem', padding: '0 11px', cursor: 'pointer' }}
            onClick={onRefresh}
            disabled={worldLoading}
            aria-label="Refresh match list"
          >
            <RefreshCw size={13} className={worldLoading ? 'spin-icon' : ''} aria-hidden="true" />
            Sync
          </button>
        </div>
      )}

      {groups.length === 0 ? (
        <div className="state-box" role={worldData?.error ? 'alert' : 'status'}>
          <span style={worldData?.error ? { color: 'var(--coral)' } : undefined}>
            {worldData?.error
              ? worldData.error
              : activeTab === 'upcoming'
              ? 'No upcoming matches in the feed right now.'
              : activeTab === 'finished'
              ? 'No finished matches in the feed right now.'
              : 'No matches match your filter.'}
          </span>
          <button type="button" className="btn-primary" onClick={onRefresh}>
            Refresh matches
          </button>
        </div>
      ) : (
        groups.map((grp, grpIdx) => {
          const isCollapsed = Boolean(collapsed[grp.label]);
          const gridId = `series-grid-${grp.key}-${grpIdx}`;
          return (
            <section key={grp.label} className="series-group">
              <button
                type="button"
                className="series-header"
                aria-expanded={!isCollapsed}
                aria-controls={gridId}
                onClick={() => setCollapsed((p) => ({ ...p, [grp.label]: !p[grp.label] }))}
              >
                <span className="series-header-left">
                  <SeriesLogo
                    logoUrl={grp.logoUrl}
                    fallbackLogos={grp.fallbackLogos}
                    name={grp.label}
                    short={grp.avatar}
                    variant={grp.cls}
                    size={28}
                  />
                  <span className="series-title">{grp.label}</span>
                </span>
                {isCollapsed ? (
                  <ChevronDown size={18} color="var(--text-muted)" aria-hidden="true" />
                ) : (
                  <ChevronUp size={18} color="var(--text-muted)" aria-hidden="true" />
                )}
              </button>

              {!isCollapsed && (
                <div id={gridId} className="match-cards-grid">
                  {grp.items.map((raw) => {
                    const parsed = parseRssScoreLine(raw.title, raw.teamInfo || []);
                    const mergeTeam = (p, info) => ({
                      name: info?.name || p.name,
                      short: info?.short || p.short,
                      logoUrl: info?.logoUrl || p.logoUrl || '',
                      score: info?.score || p.score || '',
                      overs: info?.overs || '',
                      isBatting: info?.isBatting ?? p.isBatting
                    });
                    const teamA = mergeTeam(parsed.teamA, raw.teamInfo?.[0]);
                    const teamB = mergeTeam(parsed.teamB, raw.teamInfo?.[1]);
                    const isLive = raw.state === 'live';
                    return (
                      <button
                        key={raw.id}
                        type="button"
                        className="crex-match-card"
                        onClick={() => onSelectRealMatch(raw.id)}
                      >
                        <div className="mc-top-row">
                          <span>{raw.matchLabel ? `${raw.matchLabel} (${raw.format})` : raw.format}</span>
                          <Bell
                            size={15}
                            color={pushAlerts?.enabled ? 'var(--sky)' : 'var(--text-muted)'}
                            aria-hidden="true"
                          />
                        </div>

                        <div className="mc-body">
                          <div className="mc-teams">
                            <div className="mc-team-row">
                              <span className="mc-team-id">
                                <TeamLogo logoUrl={teamA.logoUrl} name={teamA.name} short={teamA.short} size={28} />
                                <span
                                  className={`mc-team-name ${teamA.isBatting ? 'active' : ''}`}
                                  title={teamA.name}
                                >
                                  {formatTeamShort(teamA.short, teamA.name)}
                                </span>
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
                              <span className="mc-team-id">
                                <TeamLogo logoUrl={teamB.logoUrl} name={teamB.name} short={teamB.short} size={28} />
                                <span
                                  className={`mc-team-name ${teamB.isBatting ? 'active' : ''}`}
                                  title={teamB.name}
                                >
                                  {formatTeamShort(teamB.short, teamB.name)}
                                </span>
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
                              raw.latestBall?.label ? (
                                <span
                                  className="mc-live-event"
                                  aria-label={`Latest ball: ${raw.latestBall.text || raw.latestBall.label}`}
                                >
                                  <span className={getBallPillClass(raw.latestBall.kind)}>
                                    {raw.latestBall.label}
                                  </span>
                                  <span className="mc-ball-sub">
                                    <span className="crex-live-dot" aria-hidden="true" />
                                    {raw.latestBall.text || 'Ball'}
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
              )}
            </section>
          );
        })
      )}
    </div>
  );
}
