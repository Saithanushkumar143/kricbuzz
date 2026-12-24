import React from 'react';
import { Globe, RefreshCw, Activity } from 'lucide-react';

export default function WorldMatchesBar({
  data,
  loading,
  selectedRealId,
  mode,
  onSelectRealMatch,
  onSelectDemoSim,
  onRefresh
}) {
  const matches = data?.matches || [];
  const isLiveFeed = Boolean(data?.liveConnected);

  return (
    <section className="world-section" aria-label="Real world live cricket matches">
      <div className="world-head">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <h2 className="world-title">
            <Globe size={15} color="var(--emerald)" aria-hidden="true" />
            Live Matches Around the World ({matches.length})
          </h2>
          <span className={`source-badge ${isLiveFeed ? '' : 'cache'}`}>
            {isLiveFeed ? 'Live · ESPNcricinfo Feed' : 'Feed Offline'}
          </span>
        </div>

        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <button
            type="button"
            className={`icon-btn ${mode === 'sim' ? 'active' : ''}`}
            style={{
              height: 28,
              fontSize: '0.72rem',
              padding: '0 10px',
              borderColor: mode === 'sim' ? 'var(--emerald)' : undefined,
              background: mode === 'sim' ? 'var(--emerald-bg)' : undefined,
              color: mode === 'sim' ? 'var(--emerald-bright)' : undefined
            }}
            onClick={onSelectDemoSim}
          >
            <Activity size={13} aria-hidden="true" />
            Predictions Sim
          </button>

          <button
            type="button"
            className="icon-btn"
            style={{ height: 28, fontSize: '0.72rem', padding: '0 9px' }}
            onClick={onRefresh}
            disabled={loading}
            aria-label="Refresh world live scores"
          >
            <RefreshCw size={13} className={loading ? 'spin-icon' : ''} aria-hidden="true" />
            {loading ? 'Syncing...' : 'Refresh'}
          </button>
        </div>
      </div>

      {data?.error && matches.length === 0 ? (
        <div className="banner warn" role="alert">
          {data.error} — click Refresh to retry or switch to Predictions Sim.
        </div>
      ) : matches.length === 0 ? (
        <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', padding: '6px 0' }}>
          {loading ? 'Connecting to real-time ESPNcricinfo live feed...' : 'No live matches reported right now.'}
        </div>
      ) : (
        <div className="world-strip">
          {matches.map((m) => {
            const isSelected = mode === 'real' && selectedRealId === m.id;
            return (
              <button
                key={m.id}
                type="button"
                className={`world-card ${isSelected ? 'selected' : ''}`}
                style={{
                  textAlign: 'left',
                  cursor: 'pointer',
                  borderColor: isSelected ? 'var(--emerald)' : undefined,
                  borderWidth: isSelected ? 2 : 1,
                  background: isSelected ? 'var(--emerald-bg)' : undefined
                }}
                onClick={() => onSelectRealMatch(m.id)}
                aria-pressed={isSelected}
              >
                <div className="world-card-top">
                  <span className={`live-chip ${m.state}`}>
                    <span className="dot" aria-hidden="true" />
                    {m.state === 'live' ? 'LIVE' : m.state === 'result' ? 'RESULT' : 'SCHEDULED'}
                  </span>
                  <span style={{ fontSize: '0.67rem', fontWeight: 700, color: 'var(--text-dim)' }}>
                    {isSelected ? 'VIEWING' : m.format}
                  </span>
                </div>

                <div className="world-card-title">{m.title}</div>
                <div className="world-card-status">{m.status}</div>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
