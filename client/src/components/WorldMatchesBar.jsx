import React from 'react';
import { ExternalLink, Globe, RefreshCw } from 'lucide-react';

const SOURCE_LABELS = {
  cricketdata_api: 'Live · CricketData API',
  espncricinfo_rss: 'Live · ESPNcricinfo RSS',
  schedule_cache: 'Real Fixtures · Dec 24, 2026'
};

export default function WorldMatchesBar({ data, loading, onRefresh }) {
  const matches = data?.matches || [];
  const sourceLabel = SOURCE_LABELS[data?.source] || 'World Cricket';
  const isLiveFeed = Boolean(data?.liveConnected);

  return (
    <section className="world-section" aria-label="Real world cricket matches">
      <div className="world-head">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <h2 className="world-title">
            <Globe size={15} color="var(--emerald)" aria-hidden="true" />
            World Cricket Live & Today
          </h2>
          <span className={`source-badge ${isLiveFeed ? '' : 'cache'}`}>{sourceLabel}</span>
        </div>

        <button
          type="button"
          className="icon-btn"
          style={{ height: 28, fontSize: '0.72rem', padding: '0 9px' }}
          onClick={onRefresh}
          disabled={loading}
          aria-label="Refresh world cricket scores"
        >
          <RefreshCw size={13} className={loading ? 'spin-icon' : ''} aria-hidden="true" />
          {loading ? 'Refreshing...' : 'Refresh'}
        </button>
      </div>

      {matches.length === 0 ? (
        <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', padding: '6px 0' }}>
          {loading ? 'Fetching live scores around the world...' : 'No world matches available right now.'}
        </div>
      ) : (
        <div className="world-strip">
          {matches.map((m) => (
            <a
              key={m.id}
              className="world-card"
              href={m.url || 'https://www.espncricinfo.com/live-cricket-score'}
              target="_blank"
              rel="noopener noreferrer"
            >
              <div className="world-card-top">
                <span className={`live-chip ${m.state}`}>
                  <span className="dot" aria-hidden="true" />
                  {m.state === 'live' ? 'LIVE' : m.state === 'result' ? 'RESULT' : 'TODAY'}
                </span>
                <span style={{ fontSize: '0.67rem', fontWeight: 700, color: 'var(--text-dim)' }}>{m.format}</span>
              </div>

              <div className="world-card-title">{m.title}</div>
              <div className="world-card-status">{m.status}</div>

              <div className="world-card-foot">
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 185 }}>
                  {m.venue || m.series}
                </span>
                <ExternalLink size={11} aria-hidden="true" />
              </div>
            </a>
          ))}
        </div>
      )}
    </section>
  );
}
