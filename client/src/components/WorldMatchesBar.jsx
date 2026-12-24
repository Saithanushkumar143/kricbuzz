import React from 'react';
import { Globe, RefreshCw } from 'lucide-react';

export default function WorldMatchesBar({
  data,
  loading,
  selectedRealId,
  mode,
  onSelectRealMatch,
  onRefresh
}) {
  const matches = data?.matches || [];
  const isLiveFeed = Boolean(data?.liveConnected);

  return (
    <div className="scores-ribbon" role="region" aria-label="Live world cricket scores ribbon">
      <div className="scores-ribbon-inner">
        <div className="ribbon-label">
          <span className="ribbon-title">
            <Globe size={11} aria-hidden="true" />
            {isLiveFeed ? 'Live Scores' : 'Scores'}
          </span>
          <span className="ribbon-count tabular">
            {matches.length} {matches.length === 1 ? 'match' : 'matches'}
          </span>
        </div>

        <div className="world-strip">
          {matches.length === 0 ? (
            <span style={{ fontSize: '0.75rem', color: 'var(--text-dim)', padding: '6px 0' }}>
              {loading ? 'Connecting to ESPNcricinfo live feed...' : 'Live world feed unavailable in offline mode — using Interactive Demo Sim.'}
            </span>
          ) : (
            matches.map((m) => {
              const isSelected = mode === 'real' && selectedRealId === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  className={`world-card ${isSelected ? 'selected' : ''}`}
                  onClick={() => onSelectRealMatch(m.id)}
                  aria-pressed={isSelected}
                >
                  <div className="world-card-top">
                    <span className={`live-chip ${m.state}`}>
                      <span className="dot" aria-hidden="true" />
                      {m.state === 'live' ? 'LIVE' : m.state === 'result' ? 'RESULT' : 'TODAY'}
                    </span>
                    <span style={{ fontSize: '0.62rem', fontWeight: 800, color: 'var(--text-dim)' }}>
                      {isSelected ? 'ACTIVE' : m.format}
                    </span>
                  </div>
                  <div className="world-card-title">{m.title}</div>
                  <div className="world-card-status">{m.status}</div>
                </button>
              );
            })
          )}
        </div>

        <button
          type="button"
          className="icon-btn"
          style={{ flex: '0 0 auto', height: 32, padding: '0 9px' }}
          onClick={onRefresh}
          disabled={loading}
          aria-label="Refresh world scores"
          title="Refresh live scores"
        >
          <RefreshCw size={13} className={loading ? 'spin-icon' : ''} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
