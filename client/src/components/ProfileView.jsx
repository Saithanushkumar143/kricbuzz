import React, { useMemo } from 'react';
import { BarChart3, Check, Compass, LogIn, LogOut, Mail, RotateCcw, Sliders, User } from 'lucide-react';
import { analyzeViewerPatterns } from '../viewerPreferences.js';

const FORMAT_OPTIONS = ['T20', 'T20I', 'ODI', 'Test', 'T10'];

function getInitials(name) {
  const parts = String(name || 'Fan').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'F';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export default function ProfileView({
  user,
  worldData,
  viewerState,
  onUpdateSettings,
  onClearHistory,
  onOpenAuth,
  onSignOut,
  onOpenForYou
}) {
  const patterns = useMemo(() => analyzeViewerPatterns(viewerState), [viewerState]);
  const settings = viewerState?.settings || { enabled: true, preferredSeries: [], preferredFormats: [] };

  const availableSeries = useMemo(() => {
    const set = new Set();
    for (const s of settings.preferredSeries || []) {
      if (s) set.add(s);
    }
    for (const s of patterns.topSeries || []) {
      if (s.series) set.add(s.series);
    }
    for (const m of worldData?.matches || []) {
      if (m.series) set.add(m.series);
    }
    return Array.from(set);
  }, [worldData, patterns.topSeries, settings.preferredSeries]);

  function toggleSeries(seriesName) {
    const current = settings.preferredSeries || [];
    const exists = current.includes(seriesName);
    const next = exists ? current.filter((s) => s !== seriesName) : [...current, seriesName];
    onUpdateSettings({ ...settings, preferredSeries: next });
  }

  function toggleFormat(fmt) {
    const current = settings.preferredFormats || [];
    const exists = current.includes(fmt);
    const next = exists ? current.filter((f) => f !== fmt) : [...current, fmt];
    onUpdateSettings({ ...settings, preferredFormats: next });
  }

  return (
    <div className="profile-stack">
      {/* Account Card */}
      <section className="panel" aria-label="Account details">
        <div className="panel-header">
          <h2 className="panel-title">
            <User size={16} color="var(--sky)" aria-hidden="true" />
            Profile
          </h2>
          {user ? (
            <button type="button" className="btn-secondary" onClick={onSignOut}>
              <LogOut size={14} aria-hidden="true" />
              Sign out
            </button>
          ) : (
            <button type="button" className="btn-primary" style={{ height: 36 }} onClick={onOpenAuth}>
              <LogIn size={14} aria-hidden="true" />
              Sign in
            </button>
          )}
        </div>

        <div className="panel-body">
          <div className="profile-hero-row">
            <div className="profile-avatar" aria-hidden="true">
              {user ? getInitials(user.name) : <User size={22} />}
            </div>
            <div className="profile-identity">
              <div className="profile-name-row">
                <strong className="profile-name">{user ? user.name : 'Guest Viewer'}</strong>
                {user?.role && (
                  <span className="source-badge">
                    {user.role === 'admin' ? 'Admin' : 'Member'}
                  </span>
                )}
              </div>
              <div className="profile-email">
                <Mail size={13} aria-hidden="true" />
                <span>{user?.email || 'Not signed in — sign in to save your Gmail & preferences'}</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Viewer Pattern Analysis */}
      <section className="panel" aria-label="Viewer pattern analysis">
        <div className="panel-header">
          <h3 className="panel-title">
            <BarChart3 size={16} color="var(--cream)" aria-hidden="true" />
            Viewer pattern analysis
          </h3>
          <span className="source-badge tabular">
            {patterns.totalViews} {patterns.totalViews === 1 ? 'match' : 'matches'} watched
          </span>
        </div>

        <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {patterns.totalViews === 0 ? (
            <div className="state-box" style={{ padding: '16px 8px' }}>
              <span>Open matches or series to build your watching profile.</span>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-dim)' }}>
                Your most-watched tours, leagues, and formats will appear here automatically.
              </span>
            </div>
          ) : (
            <>
              <div className="profile-kpi-row">
                <div className="info-kv">
                  <span className="info-k">Most watched series</span>
                  <span className="info-v">{patterns.favoriteSeries || '—'}</span>
                </div>
                <div className="info-kv">
                  <span className="info-k">Favorite format</span>
                  <span className="info-v">{patterns.favoriteFormat || '—'}</span>
                </div>
              </div>

              <div className="profile-bars-list">
                <div className="profile-subhead">Top watched series</div>
                {patterns.topSeries.slice(0, 5).map((item) => (
                  <div key={item.series} className="profile-bar-item">
                    <div className="profile-bar-meta">
                      <span className="profile-bar-name">{item.series}</span>
                      <span className="profile-bar-count tabular">
                        {item.count} {item.count === 1 ? 'view' : 'views'} ({item.sharePct}%)
                      </span>
                    </div>
                    <div className="profile-bar-track" aria-hidden="true">
                      <span className="profile-bar-fill" style={{ width: `${Math.max(8, item.sharePct)}%` }} />
                    </div>
                  </div>
                ))}
              </div>

              {patterns.topFormats.length > 0 && (
                <div>
                  <div className="profile-subhead">Format breakdown</div>
                  <div className="profile-chip-wrap">
                    {patterns.topFormats.map((f) => (
                      <span key={f.format} className="source-badge tabular">
                        {f.format}: {f.sharePct}%
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </section>

      {/* Recommendation Settings */}
      <section className="panel" aria-label="Recommendation settings">
        <div className="panel-header">
          <h3 className="panel-title">
            <Sliders size={16} color="var(--sky)" aria-hidden="true" />
            Recommendations
          </h3>
          <button type="button" className="btn-secondary" onClick={onOpenForYou}>
            <Compass size={14} aria-hidden="true" />
            Open For You
          </button>
        </div>

        <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="profile-toggle-row">
            <div>
              <div className="profile-toggle-title">Personalized For You feed</div>
              <div className="profile-toggle-desc">
                Rank matches and series in For You from your viewing habits and pinned picks.
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={Boolean(settings.enabled)}
              aria-label="Toggle personalized recommendations"
              className={`profile-switch ${settings.enabled ? 'on' : ''}`}
              onClick={() => onUpdateSettings({ ...settings, enabled: !settings.enabled })}
            >
              <span className="profile-switch-thumb" />
            </button>
          </div>

          <div>
            <div className="profile-subhead">Pin favorite series</div>
            {availableSeries.length === 0 ? (
              <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                No live series loaded yet. Refresh Matches to pick your favorites.
              </div>
            ) : (
              <div className="profile-chip-wrap" role="group" aria-label="Select preferred series">
                {availableSeries.map((seriesName) => {
                  const active = (settings.preferredSeries || []).includes(seriesName);
                  return (
                    <button
                      key={seriesName}
                      type="button"
                      className={`profile-pref-chip ${active ? 'active' : ''}`}
                      aria-pressed={active}
                      onClick={() => toggleSeries(seriesName)}
                    >
                      {active && <Check size={13} aria-hidden="true" />}
                      <span>{seriesName}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div>
            <div className="profile-subhead">Preferred formats</div>
            <div className="profile-chip-wrap" role="group" aria-label="Select preferred formats">
              {FORMAT_OPTIONS.map((fmt) => {
                const active = (settings.preferredFormats || []).includes(fmt);
                return (
                  <button
                    key={fmt}
                    type="button"
                    className={`profile-pref-chip ${active ? 'active' : ''}`}
                    aria-pressed={active}
                    onClick={() => toggleFormat(fmt)}
                  >
                    {active && <Check size={13} aria-hidden="true" />}
                    <span>{fmt}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {patterns.totalViews > 0 && (
            <div style={{ display: 'flex', justifyContent: 'flex-end', paddingTop: 4 }}>
              <button type="button" className="btn-secondary danger" onClick={onClearHistory}>
                <RotateCcw size={13} aria-hidden="true" />
                Reset watch history
              </button>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
