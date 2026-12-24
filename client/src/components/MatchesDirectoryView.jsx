import React, { useMemo, useState } from 'react';
import { Bell, ChevronDown, ChevronUp, RefreshCw } from 'lucide-react';

function getFlagClass(code) {
  const known = ['IND', 'SL', 'AUS', 'BLR', 'CHE', 'REN', 'HUR'];
  return known.includes(code) ? `flag-${code}` : 'flag-DEFAULT';
}

function parseRssScoreLine(title) {
  // e.g. "India 29/0 * v Sri Lanka" or "Bengal 424/8 v Keralam 276/10 *"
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
  return {
    teamA: parseTeam(parts[0] || ''),
    teamB: parseTeam(parts[1] || '')
  };
}

function classifySeries(title) {
  const t = title.toLowerCase();
  if (/india\s.*sri lanka|sri lanka\s.*india|australia|england|pakistan|south africa|new zealand|west indies|bangladesh/.test(t)) {
    return { key: 'intl', label: 'International Series 2026', avatar: 'INT', cls: '' };
  }
  if (/renegades|hurricanes|sixers|heat|scorchers|stars|thunder|strikers/.test(t)) {
    return { key: 'bbl', label: 'Big Bash League 2026-27', avatar: 'BBL', cls: 'bbl' };
  }
  return { key: 'dom', label: 'Domestic & Global Live', avatar: 'DOM', cls: 'dom' };
}

export default function MatchesDirectoryView({
  worldData,
  worldLoading,
  simMatches,
  activeTab,
  searchQuery,
  onSelectRealMatch,
  onSelectSimMatch,
  onRefresh,
  pushAlerts
}) {
  const [collapsed, setCollapsed] = useState({});

  const groups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const real = worldData?.matches || [];

    const filteredReal = real.filter((m) => {
      if (q && !`${m.title} ${m.status}`.toLowerCase().includes(q)) return false;
      if (activeTab === 'live') return m.state === 'live';
      if (activeTab === 'upcoming') return m.state === 'upcoming';
      if (activeTab === 'finished') return m.state === 'result';
      return true; // 'for_you'
    });

    const filteredSim = (simMatches || []).filter((m) => {
      if (q && !`${m.title} ${m.teamA} ${m.teamB}`.toLowerCase().includes(q)) return false;
      if (activeTab === 'live') return m.status !== 'completed';
      if (activeTab === 'upcoming') return false;
      if (activeTab === 'finished') return m.status === 'completed';
      return true;
    });

    const map = new Map();

    // Put international & BBL live matches first
    for (const m of filteredReal) {
      const cat = classifySeries(m.title);
      if (!map.has(cat.key)) map.set(cat.key, { ...cat, items: [] });
      map.get(cat.key).items.push({ kind: 'real', raw: m });
    }

    // Add interactive Krikbuzz Demo Sim series (predictions, chat, WS replay!)
    if (filteredSim.length > 0) {
      map.set('sim', {
        key: 'sim',
        label: 'Krikbuzz Live Sim · Predictions & Chat',
        avatar: 'SIM',
        cls: 'sim',
        items: filteredSim.map((m) => ({ kind: 'sim', raw: m }))
      });
    }

    return Array.from(map.values()).sort((a, b) => {
      const order = { intl: 0, bbl: 1, sim: 2, dom: 3 };
      return (order[a.key] ?? 9) - (order[b.key] ?? 9);
    });
  }, [worldData, simMatches, activeTab, searchQuery]);

  if (worldLoading && groups.length === 0) {
    return (
      <div className="state-box">
        <div className="spinner" />
        <span>Loading live cricket matches worldwide...</span>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {worldData?.liveConnected && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 2px' }}>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600 }}>
            Live from ESPNcricinfo · {worldData.matches.length} real matches
          </span>
          <button
            type="button"
            className="btn-secondary"
            style={{ height: 28, fontSize: '0.72rem', padding: '0 10px' }}
            onClick={onRefresh}
            disabled={worldLoading}
          >
            <RefreshCw size={12} className={worldLoading ? 'spin-icon' : ''} />
            Sync
          </button>
        </div>
      )}

      {groups.length === 0 ? (
        <div className="state-box">
          <span>
            {worldData?.error
              ? worldData.error
              : activeTab === 'upcoming'
              ? 'No upcoming matches listed in the live feed right now. Check Live or For you!'
              : 'No matches match your filter right now.'}
          </span>
          <button type="button" className="btn-primary" onClick={onRefresh}>
            Refresh Matches
          </button>
        </div>
      ) : (
        groups.map((grp) => {
          const isCollapsed = Boolean(collapsed[grp.key]);
          return (
            <section key={grp.key} className="series-group">
              <button
                type="button"
                className="series-header"
                onClick={() => setCollapsed((p) => ({ ...p, [grp.key]: !p[grp.key] }))}
              >
                <span className="series-header-left">
                  <span className={`series-avatar ${grp.cls}`}>{grp.avatar}</span>
                  <span className="series-title">{grp.label}</span>
                </span>
                {isCollapsed ? <ChevronDown size={18} color="var(--text-muted)" /> : <ChevronUp size={18} color="var(--text-muted)" />}
              </button>

              {!isCollapsed && (
                <div className="match-cards-grid">
                  {grp.items.map(({ kind, raw }) => {
                    if (kind === 'sim') {
                      const inn1 = raw.inningsSummary?.[0];
                      const inn2 = raw.inningsSummary?.[1];
                      const isLive = raw.status !== 'completed';
                      return (
                        <button
                          key={`sim-${raw.id}`}
                          type="button"
                          className="crex-match-card"
                          onClick={() => onSelectSimMatch(raw.id)}
                        >
                          <div className="mc-top-row">
                            <span>{raw.format} · Interactive Sim ({raw.id})</span>
                            <Bell size={15} color={pushAlerts?.enabled ? 'var(--sky)' : 'var(--text-dim)'} />
                          </div>

                          <div className="mc-body">
                            <div className="mc-teams">
                              <div className="mc-team-row">
                                <span className="mc-team-id">
                                  <span className={`mc-flag ${getFlagClass(raw.teamAShort)}`}>{raw.teamAShort}</span>
                                  <span className={`mc-team-name ${isLive ? 'active' : ''}`}>{raw.teamAShort}</span>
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
                                  <span className="mc-team-name">{raw.teamBShort}</span>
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
                                <span className="crex-live-text">
                                  <span className="crex-live-dot" /> Live
                                </span>
                              ) : (
                                <>
                                  <span className="mc-result-big">Final</span>
                                  <span className="mc-result-sub">{raw.resultText}</span>
                                </>
                              )}
                            </div>
                          </div>

                          <div className="mc-footer">
                            {isLive ? 'Predictions, Fan Chat & WS Replay active · Every 2.5s' : raw.resultText || 'Completed'}
                          </div>
                        </button>
                      );
                    }

                    // REAL ESPNcricinfo live match card
                    const { teamA, teamB } = parseRssScoreLine(raw.title);
                    const isLive = raw.state === 'live';
                    return (
                      <button
                        key={raw.id}
                        type="button"
                        className="crex-match-card"
                        onClick={() => onSelectRealMatch(raw.id)}
                      >
                        <div className="mc-top-row">
                          <span>{raw.format} · Real World Match</span>
                          <Bell size={15} color="var(--text-dim)" />
                        </div>

                        <div className="mc-body">
                          <div className="mc-teams">
                            <div className="mc-team-row">
                              <span className="mc-team-id">
                                <span className={`mc-flag ${getFlagClass(teamA.short)}`}>{teamA.short}</span>
                                <span className={`mc-team-name ${teamA.isBatting ? 'active' : ''}`}>{teamA.name}</span>
                              </span>
                              {teamA.score ? (
                                <span className="mc-score-group tabular">
                                  <span className={`mc-score ${teamA.isBatting && isLive ? 'live-num' : ''}`}>
                                    {teamA.score}
                                  </span>
                                  {teamA.isBatting && <span aria-hidden="true" style={{ fontSize: '0.78rem' }}>🏏</span>}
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
                                <span className="mc-score-group tabular">
                                  <span className={`mc-score ${teamB.isBatting && isLive ? 'live-num' : ''}`}>
                                    {teamB.score}
                                  </span>
                                  {teamB.isBatting && <span aria-hidden="true" style={{ fontSize: '0.78rem' }}>🏏</span>}
                                </span>
                              ) : (
                                <span className="mc-yet">Yet to bat</span>
                              )}
                            </div>
                          </div>

                          <div className="mc-status-col">
                            {isLive ? (
                              <span className="crex-live-text">
                                <span className="crex-live-dot" /> Live
                              </span>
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
