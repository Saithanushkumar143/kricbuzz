import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Trophy } from 'lucide-react';

function getFlagClass(code) {
  const known = ['IND', 'SL', 'AUS', 'BLR', 'CHE', 'REN', 'HUR'];
  return known.includes(code) ? `flag-${code}` : 'flag-DEFAULT';
}

function parseRssScoreLine(title) {
  const parts = String(title || '').split(/\s+v(?:s)?\.?\s+/i);
  const parseTeam = (raw) => {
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
      words.length === 0
        ? 'TM'
        : words.length === 1
        ? words[0].slice(0, 3).toUpperCase()
        : words.slice(0, 3).map((w) => w[0]).join('').toUpperCase();
    return { name: name || 'Team', short, score, isBatting };
  };
  return { teamA: parseTeam(parts[0] || ''), teamB: parseTeam(parts[1] || '') };
}

function getCategory(seriesName) {
  const s = String(seriesName || '').toLowerCase();
  if (/tour of|international|australia series/.test(s)) return 'intl';
  if (/big bash|ispl|franchise|ipl/.test(s)) return 'league';
  if (/krikbuzz live sim/.test(s)) return 'sim';
  return 'dom';
}

const FILTER_CHIPS = [
  { id: 'all', label: 'All Series' },
  { id: 'intl', label: 'International' },
  { id: 'league', label: 'T20 Leagues' },
  { id: 'dom', label: 'Domestic' },
  { id: 'sim', label: 'Live Sim' }
];

export default function SeriesView({
  worldData,
  simMatches,
  searchQuery,
  onSelectRealMatch,
  onSelectSimMatch
}) {
  const [filter, setFilter] = useState('all');
  const [expanded, setExpanded] = useState({});

  const seriesGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const map = new Map();

    for (const m of worldData?.matches || []) {
      const series = m.series || 'Domestic & Global Live';
      if (q && !`${series} ${m.title} ${m.status}`.toLowerCase().includes(q)) continue;
      const cat = getCategory(series);
      if (filter !== 'all' && cat !== filter) continue;

      if (!map.has(series)) {
        map.set(series, {
          name: series,
          category: cat,
          liveCount: 0,
          items: []
        });
      }
      const g = map.get(series);
      if (m.state === 'live') g.liveCount += 1;
      g.items.push({ kind: 'real', raw: m });
    }

    const filteredSim = (simMatches || []).filter((m) => {
      if (q && !`krikbuzz live sim ${m.title} ${m.teamA} ${m.teamB}`.toLowerCase().includes(q)) return false;
      return filter === 'all' || filter === 'sim';
    });

    if (filteredSim.length > 0) {
      map.set('Krikbuzz Live Sim · T10 & T5', {
        name: 'Krikbuzz Live Sim · T10 & T5',
        category: 'sim',
        liveCount: filteredSim.filter((m) => m.status !== 'completed').length,
        items: filteredSim.map((m) => ({ kind: 'sim', raw: m }))
      });
    }

    const order = { intl: 0, league: 1, sim: 2, dom: 3 };
    return Array.from(map.values()).sort(
      (a, b) => (order[a.category] ?? 9) - (order[b.category] ?? 9) || b.liveCount - a.liveCount
    );
  }, [worldData, simMatches, filter, searchQuery]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Trophy size={18} color="var(--cream)" />
          <h2 style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: '1.15rem', fontWeight: 700 }}>
            Series Wise Matches
          </h2>
        </div>
        <span className="source-badge tabular">{seriesGroups.length} series</span>
      </div>

      {/* Category Filter Chips */}
      <div style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 2 }}>
        {FILTER_CHIPS.map((c) => (
          <button
            key={c.id}
            type="button"
            className="chip"
            style={
              filter === c.id
                ? { background: 'var(--sky-bg)', borderColor: 'var(--sky)', color: 'var(--sky-bright)' }
                : undefined
            }
            onClick={() => setFilter(c.id)}
          >
            {c.label}
          </button>
        ))}
      </div>

      {seriesGroups.length === 0 ? (
        <div className="state-box">No series match this filter right now.</div>
      ) : (
        seriesGroups.map((grp) => {
          const isOpen = expanded[grp.name] !== false;
          const badgeCls =
            grp.category === 'league' ? 'bbl' : grp.category === 'sim' ? 'sim' : grp.category === 'dom' ? 'dom' : '';
          const shortBadge =
            grp.category === 'intl' ? 'INT' : grp.category === 'league' ? 'T20' : grp.category === 'sim' ? 'SIM' : 'DOM';

          return (
            <section key={grp.name} className="panel">
              <button
                type="button"
                className="panel-header"
                style={{ width: '100%', border: 'none', borderBottom: isOpen ? '1px solid var(--border)' : 'none', cursor: 'pointer', textAlign: 'left' }}
                onClick={() => setExpanded((p) => ({ ...p, [grp.name]: !isOpen }))}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                  <span className={`series-avatar ${badgeCls}`}>{shortBadge}</span>
                  <div style={{ minWidth: 0 }}>
                    <div className="series-title">{grp.name}</div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }} className="tabular">
                      {grp.items.length} match{grp.items.length === 1 ? '' : 'es'}
                      {grp.liveCount > 0 ? ` · ${grp.liveCount} live` : ''}
                    </div>
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  {grp.liveCount > 0 && (
                    <span className="live-chip">
                      <span className="dot" /> {grp.liveCount} Live
                    </span>
                  )}
                  {isOpen ? <ChevronUp size={17} color="var(--text-muted)" /> : <ChevronDown size={17} color="var(--text-muted)" />}
                </div>
              </button>

              {isOpen && (
                <div className="panel-body" style={{ padding: 11 }}>
                  <div className="match-cards-grid">
                    {grp.items.map(({ kind, raw }) => {
                      if (kind === 'sim') {
                        const inn1 = raw.inningsSummary?.[0];
                        const inn2 = raw.inningsSummary?.[1];
                        const isLive = raw.status !== 'completed';
                        return (
                          <button
                            key={`series-sim-${raw.id}`}
                            type="button"
                            className="crex-match-card"
                            onClick={() => onSelectSimMatch(raw.id)}
                          >
                            <div className="mc-top-row">
                              <span>{raw.format} · Interactive Sim</span>
                              <span style={{ color: 'var(--sky-bright)', fontWeight: 700 }}>{raw.id}</span>
                            </div>
                            <div className="mc-body">
                              <div className="mc-teams">
                                <div className="mc-team-row">
                                  <span className="mc-team-id">
                                    <span className={`mc-flag ${getFlagClass(raw.teamAShort)}`}>{raw.teamAShort}</span>
                                    <span className="mc-team-name active">{raw.teamA}</span>
                                  </span>
                                  <span className="mc-score-group tabular">
                                    <span className={`mc-score ${isLive && (!inn2 || inn2.overs === '0.0') ? 'live-num' : ''}`}>
                                      {inn1 ? `${inn1.runs}-${inn1.wickets}` : '0-0'}
                                    </span>
                                    <span className="mc-overs">{inn1?.overs || '0.0'}</span>
                                  </span>
                                </div>
                                <div className="mc-team-row">
                                  <span className="mc-team-id">
                                    <span className={`mc-flag ${getFlagClass(raw.teamBShort)}`}>{raw.teamBShort}</span>
                                    <span className="mc-team-name">{raw.teamB}</span>
                                  </span>
                                  {inn2 && (inn2.runs > 0 || inn2.overs !== '0.0') ? (
                                    <span className="mc-score-group tabular">
                                      <span className={`mc-score ${isLive ? 'live-num' : ''}`}>
                                        {inn2.runs}-{inn2.wickets}
                                      </span>
                                      <span className="mc-overs">{inn2.overs}</span>
                                    </span>
                                  ) : (
                                    <span className="mc-yet">Yet to bat</span>
                                  )}
                                </div>
                              </div>
                              <div className="mc-status-col">
                                {isLive ? (
                                  <span className="crex-live-text"><span className="crex-live-dot" /> Live</span>
                                ) : (
                                  <span className="mc-result-big">Final</span>
                                )}
                              </div>
                            </div>
                          </button>
                        );
                      }

                      const { teamA, teamB } = parseRssScoreLine(raw.title);
                      const isLive = raw.state === 'live';
                      return (
                        <button
                          key={`series-real-${raw.id}`}
                          type="button"
                          className="crex-match-card"
                          onClick={() => onSelectRealMatch(raw.id)}
                        >
                          <div className="mc-top-row">
                            <span>{raw.format} · World Match</span>
                          </div>
                          <div className="mc-body">
                            <div className="mc-teams">
                              <div className="mc-team-row">
                                <span className="mc-team-id">
                                  <span className={`mc-flag ${getFlagClass(teamA.short)}`}>{teamA.short}</span>
                                  <span className={`mc-team-name ${teamA.isBatting ? 'active' : ''}`}>{teamA.name}</span>
                                </span>
                                {teamA.score ? (
                                  <span className="mc-score tabular" style={{ color: teamA.isBatting && isLive ? 'var(--sky-bright)' : undefined }}>
                                    {teamA.score}
                                  </span>
                                ) : (
                                  <span className="mc-yet">Yet to bat</span>
                                )}
                              </div>
                              <div className="mc-team-row">
                                <span className="mc-team-id">
                                  <span className={`mc-flag ${getFlagClass(teamB.short)}`}>{teamB.short}</span>
                                  <span className={`mc-team-name ${teamB.isBatting ? 'active' : ''}`}>{teamB.name}</span>
                                </span>
                                {teamB.score ? (
                                  <span className="mc-score tabular" style={{ color: teamB.isBatting && isLive ? 'var(--sky-bright)' : undefined }}>
                                    {teamB.score}
                                  </span>
                                ) : (
                                  <span className="mc-yet">Yet to bat</span>
                                )}
                              </div>
                            </div>
                            <div className="mc-status-col">
                              {isLive ? (
                                <span className="crex-live-text"><span className="crex-live-dot" /> Live</span>
                              ) : (
                                <span className="mc-result-big">{raw.state === 'result' ? 'Result' : 'Soon'}</span>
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
