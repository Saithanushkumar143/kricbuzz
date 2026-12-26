import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Trophy } from 'lucide-react';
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

function resolveMatchTeams(raw) {
  const parsed = parseRssScoreLine(raw.title, raw.teamInfo || []);
  const merge = (p, info) => ({
    name: info?.name || p.name,
    short: info?.short || p.short,
    logoUrl: info?.logoUrl || p.logoUrl || '',
    score: info?.score || p.score || '',
    overs: info?.overs || '',
    isBatting: info?.isBatting ?? p.isBatting
  });
  return {
    teamA: merge(parsed.teamA, raw.teamInfo?.[0]),
    teamB: merge(parsed.teamB, raw.teamInfo?.[1])
  };
}

function getCategory(seriesName) {
  const s = String(seriesName || '').toLowerCase();
  if (/\btour of\b|\binternational\b|\bwomen tour\b|\bseries\b|\btest championship\b|\btri-series\b|\bworld cup\b|\bchampions trophy\b|\basia cup\b/.test(s)) {
    return 'intl';
  }
  if (/\bbig bash\b|\bpremier league\b|\bispl\b|\bipl\b|\bpsl\b|\bsa20\b|\bilt20\b|\bcpl\b|\bt20 cup\b|\btrophy t20\b|\bfranchise\b|\bsuper smash\b|\bwoman'?s twenty20\b|\bwomen'?s twenty20\b|\bblaze\b|\bhundred\b/.test(s)) {
    return 'league';
  }
  return 'dom';
}

function buildSeriesBadge(seriesName, seriesAbbr) {
  const abbr = String(seriesAbbr || '').trim();
  if (abbr && abbr.length <= 4 && !/\s/.test(abbr)) return abbr.toUpperCase();
  const clean = String(seriesName || '')
    .replace(/\b(20\d{2}([/-]\d{2,4})?|tour|of|the|women|cup|trophy|league|cricket|series|silver|match)\b/gi, ' ')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .trim();
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return words.slice(0, 3).map((w) => w[0]).join('').toUpperCase();
  }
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

const FILTER_CHIPS = [
  { id: 'all', label: 'All series' },
  { id: 'intl', label: 'International' },
  { id: 'league', label: 'T20 & T10 leagues' },
  { id: 'dom', label: 'Domestic' }
];

export default function SeriesView({ worldData, searchQuery, onSelectRealMatch }) {
  const [filter, setFilter] = useState('all');
  const [expanded, setExpanded] = useState({});

  const seriesGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const map = new Map();

    for (const m of worldData?.matches || []) {
      const series = m.series || 'Live Cricket';
      if (q && !`${series} ${m.matchLabel || ''} ${m.title} ${m.status}`.toLowerCase().includes(q)) continue;
      const cat = getCategory(series);
      if (filter !== 'all' && cat !== filter) continue;

      if (!map.has(series)) {
        map.set(series, {
          name: series,
          badge: buildSeriesBadge(series, m.seriesAbbr),
          logoUrl: m.seriesLogoUrl || '',
          fallbackLogos: collectFallbackLogos(m),
          category: cat,
          liveCount: 0,
          items: []
        });
      }
      const g = map.get(series);
      if (!g.logoUrl && m.seriesLogoUrl) g.logoUrl = m.seriesLogoUrl;
      const nextLogos = collectFallbackLogos(m);
      if (g.fallbackLogos.length < 2 && nextLogos.length > 0) {
        g.fallbackLogos = Array.from(new Set([...g.fallbackLogos, ...nextLogos])).slice(0, 2);
      }
      if (m.state === 'live') g.liveCount += 1;
      g.items.push(m);
    }

    const order = { intl: 0, league: 1, dom: 2 };
    return Array.from(map.values()).sort(
      (a, b) => (order[a.category] ?? 9) - (order[b.category] ?? 9) || b.liveCount - a.liveCount
    );
  }, [worldData, filter, searchQuery]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Trophy size={18} color="var(--cream)" aria-hidden="true" />
          <h2 style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: '1.15rem', fontWeight: 700 }}>
            Series matches
          </h2>
        </div>
        <span className="source-badge tabular" role="status" aria-live="polite">
          {seriesGroups.length} series
        </span>
      </div>

      <div
        role="group"
        aria-label="Filter series by category"
        className="series-filter-bar"
      >
        {FILTER_CHIPS.map((c) => {
          const isActive = filter === c.id;
          return (
            <button
              key={c.id}
              type="button"
              className="chip"
              aria-pressed={isActive}
              style={{
                minHeight: 40,
                padding: '6px 14px',
                cursor: 'pointer',
                whiteSpace: 'nowrap',
                flexShrink: 0,
                ...(isActive
                  ? { background: 'var(--sky-bg)', borderColor: 'var(--sky)', color: 'var(--sky-bright)' }
                  : undefined)
              }}
              onClick={() => setFilter(c.id)}
            >
              {c.label}
            </button>
          );
        })}
      </div>

      {seriesGroups.length === 0 ? (
        <div className="state-box" role="status" aria-live="polite">
          <span>
            {searchQuery.trim()
              ? `No series found for "${searchQuery.trim()}".`
              : 'No series match this category right now.'}
          </span>
          {filter !== 'all' && (
            <button
              type="button"
              className="btn-secondary"
              style={{ minHeight: 40, cursor: 'pointer', marginTop: 4 }}
              onClick={() => setFilter('all')}
            >
              Show all series
            </button>
          )}
        </div>
      ) : (
        seriesGroups.map((grp, idx) => {
          const isOpen = expanded[grp.name] !== false;
          const badgeCls = grp.category === 'league' ? 'bbl' : grp.category === 'dom' ? 'dom' : '';
          const shortBadge = grp.badge || (grp.category === 'intl' ? 'INT' : grp.category === 'league' ? 'T20' : 'DOM');
          const panelId = `series-panel-${idx}`;

          return (
            <section key={grp.name} className="panel">
              <button
                type="button"
                className="panel-header"
                aria-expanded={isOpen}
                aria-controls={panelId}
                style={{
                  width: '100%',
                  minHeight: 52,
                  border: 'none',
                  borderBottom: isOpen ? '1px solid var(--border)' : 'none',
                  cursor: 'pointer',
                  textAlign: 'left'
                }}
                onClick={() => setExpanded((p) => ({ ...p, [grp.name]: !isOpen }))}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                  <SeriesLogo
                    logoUrl={grp.logoUrl}
                    fallbackLogos={grp.fallbackLogos}
                    name={grp.name}
                    short={shortBadge}
                    variant={badgeCls}
                    size={32}
                  />
                  <div style={{ minWidth: 0 }}>
                    <div className="series-title">{grp.name}</div>
                    <div
                      style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: '0.74rem', color: 'var(--text-muted)' }}
                      className="tabular"
                    >
                      <span>{grp.items.length} match{grp.items.length === 1 ? '' : 'es'}</span>
                      {grp.liveCount > 0 && (
                        <span style={{ color: 'var(--coral)', fontWeight: 600 }}>{grp.liveCount} live</span>
                      )}
                    </div>
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                  {grp.liveCount > 0 && (
                    <span className="live-chip">
                      <span className="dot" aria-hidden="true" /> {grp.liveCount} live
                    </span>
                  )}
                  {isOpen
                    ? <ChevronUp size={17} color="var(--text-muted)" aria-hidden="true" />
                    : <ChevronDown size={17} color="var(--text-muted)" aria-hidden="true" />}
                </div>
              </button>

              {isOpen && (
                <div id={panelId} className="panel-body" style={{ padding: 11 }}>
                  <div className="match-cards-grid">
                    {grp.items.map((raw) => {
                      const { teamA, teamB } = resolveMatchTeams(raw);
                      const isLive = raw.state === 'live';
                      const stateLabel = isLive ? 'live' : raw.state === 'result' ? 'result' : 'upcoming';
                      return (
                        <button
                          key={`series-real-${raw.id}`}
                          type="button"
                          className="crex-match-card"
                          aria-label={`${teamA.name} vs ${teamB.name}, ${stateLabel}${raw.status ? `, ${raw.status}` : ''}`}
                          onClick={() => onSelectRealMatch(raw.id)}
                        >
                          <div className="mc-top-row">
                            <span>{raw.matchLabel || raw.format}</span>
                            {raw.matchLabel && raw.format && (
                              <span style={{ color: 'var(--text-dim)' }}>{raw.format}</span>
                            )}
                          </div>
                          <div className="mc-body">
                            <div className="mc-teams">
                              <div className="mc-team-row">
                                <span className="mc-team-id">
                                  <TeamLogo logoUrl={teamA.logoUrl} name={teamA.name} short={teamA.short} size={28} />
                                  <span className={`mc-team-name ${teamA.isBatting ? 'active' : ''}`} title={teamA.name}>
                                    {String(teamA.short || teamA.name).toUpperCase()}
                                  </span>
                                </span>
                                {teamA.score ? (
                                  <span className="mc-score-group tabular">
                                    <span className="mc-score" style={{ color: teamA.isBatting && isLive ? 'var(--sky-bright)' : undefined }}>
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
                                  <span className={`mc-team-name ${teamB.isBatting ? 'active' : ''}`} title={teamB.name}>
                                    {String(teamB.short || teamB.name).toUpperCase()}
                                  </span>
                                </span>
                                {teamB.score ? (
                                  <span className="mc-score-group tabular">
                                    <span className="mc-score" style={{ color: teamB.isBatting && isLive ? 'var(--sky-bright)' : undefined }}>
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
                                  <span className="crex-live-text"><span className="crex-live-dot" aria-hidden="true" /> Live</span>
                                )
                              ) : (
                                <span className="mc-result-big">{raw.state === 'result' ? 'Result' : 'Upcoming'}</span>
                              )}
                            </div>
                          </div>
                          <div className="mc-footer">{raw.status}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>
          );
        })
      )}
    </div>
  );
}
