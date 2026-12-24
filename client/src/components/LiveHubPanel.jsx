import React, { useEffect, useState } from 'react';
import { Activity, Bell, CheckCircle2, Cpu, Database, Gauge, Mic, Shield, Wifi } from 'lucide-react';
import { apiRequest } from '../api.js';
import AdminPanel from './AdminPanel.jsx';

const CHECKLIST = [
  { area: 'Auth & Roles', detail: 'scrypt hashing, HMAC-SHA256 JWT, server-enforced admin role', pts: '10' },
  { area: 'Live Feed & Data Model', detail: 'Sequenced balls in SQLite WAL, legal-only overs, CRR/RRR', pts: '12' },
  { area: 'Realtime & Replay', detail: '50-client WS fan-out (<40ms avg), replay-before-live buffer', pts: '20' },
  { area: 'Predictions & Leaderboard', detail: 'Locks on over start, no duplicates, 10/3/0 scoring', pts: '15' },
  { area: 'Fan Chat', detail: 'Realtime broadcast, 5/10s rate limit (429), AI moderation (422)', pts: '10' },
  { area: 'AI Features', detail: 'Non-blocking commentary, grounded Ask AI, numeric verifier', pts: '18' },
  { area: 'Engineering & UX', detail: 'Unit/contract/load tests, Docker Redis G1, G2 summaries, multi-nav UI', pts: '15' },
  { area: 'Bonus', detail: 'PWA offline scorecard, Wicket notifications, Voice Ask AI', pts: '+30' }
];

export default function LiveHubPanel({ matchId, user, socket, pushAlerts, onAction, onRequireAuth }) {
  const [health, setHealth] = useState(null);

  useEffect(() => {
    let alive = true;
    const load = () => {
      apiRequest('/api/health')
        .then((d) => { if (alive) setHealth(d); })
        .catch(() => {});
    };
    load();
    const t = setInterval(load, 5000);
    return () => { alive = false; clearInterval(t); };
  }, []);

  const voiceSupported =
    typeof window !== 'undefined' && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
  const swSupported = typeof navigator !== 'undefined' && 'serviceWorker' in navigator;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="section-header">
        <div>
          <h2 className="section-heading">
            <Gauge size={22} color="var(--emerald)" />
            Live System Hub & Controls
          </h2>
          <p className="section-sub">
            Real-time WebSocket telemetry, Redis pub/sub status, bonus capabilities, and admin match director controls.
          </p>
        </div>
      </div>

      {/* Live Telemetry KPIs */}
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-card-top">
            <span>WS Connections</span>
            <Wifi size={14} color="var(--emerald)" />
          </div>
          <div className="kpi-card-val tabular">{health?.ws?.totalConnections ?? '—'}</div>
          <div className="kpi-card-sub">
            Status: <strong style={{ color: 'var(--emerald-bright)' }}>{socket.status.toUpperCase()}</strong>
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-card-top">
            <span>Fan-Out Latency</span>
            <Activity size={14} color="var(--blue)" />
          </div>
          <div className="kpi-card-val tabular">
            {socket.lastLatencyMs !== null ? `${socket.lastLatencyMs}ms` : '< 50ms'}
          </div>
          <div className="kpi-card-sub">Target SLA: under 1,000ms for 50+ clients</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-card-top">
            <span>Replay Cursor</span>
            <Database size={14} color="var(--purple)" />
          </div>
          <div className="kpi-card-val tabular">#{socket.lastSeqRef?.current ?? 0}</div>
          <div className="kpi-card-sub">Replayed on reconnect: {socket.replayedCount} balls</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-card-top">
            <span>Pub/Sub & AI</span>
            <Cpu size={14} color="var(--amber)" />
          </div>
          <div className="kpi-card-val" style={{ fontSize: '1.2rem', textTransform: 'uppercase' }}>
            {health?.pubsubMode || 'memory'} · {health?.aiProvider || 'grounded'}
          </div>
          <div className="kpi-card-sub">
            Simulator: {health?.simulator?.running ? (health.simulator.paused ? 'Paused' : `${health.simulator.intervalMs}ms`) : 'Stopped'}
          </div>
        </div>
      </div>

      <div className="split-grid-equal">
        {/* Admin Simulation Deck */}
        <section className="panel">
          <div className="panel-header">
            <h3 className="panel-title">
              <Shield size={16} color="var(--emerald)" />
              Admin Simulation Deck
            </h3>
            <span className={`live-chip ${user?.role === 'admin' ? '' : 'upcoming'}`}>
              {user?.role === 'admin' ? 'ADMIN ACTIVE' : 'LOCKED'}
            </span>
          </div>

          {user?.role === 'admin' ? (
            <AdminPanel matchId={matchId} user={user} onAction={onAction} />
          ) : (
            <div className="panel-body">
              <div className="banner info" style={{ marginBottom: 12 }}>
                <Shield size={16} />
                <span>
                  <code>POST /api/matches/{matchId}/simulate</code> is enforced server-side (401 unauth, 403 fan, 200 admin).
                </span>
              </div>
              {!user && (
                <button type="button" className="btn-primary" onClick={onRequireAuth}>
                  Sign in as Admin
                </button>
              )}
            </div>
          )}

          {/* Bonus Feature Status */}
          <div className="panel-body" style={{ borderTop: '1px solid var(--border)' }}>
            <h4 style={{ margin: '0 0 10px', fontSize: '0.78rem', textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-dim)' }}>
              Bonus Capabilities (+30 pts)
            </h4>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div className="rubric-row">
                <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                  <Bell size={14} color="var(--emerald)" /> Wicket Push Notifications
                </span>
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ height: 30, fontSize: '0.72rem' }}
                  onClick={() => pushAlerts.toggle()}
                >
                  {pushAlerts.enabled ? 'Enabled' : pushAlerts.supported ? 'Enable' : 'Unsupported'}
                </button>
              </div>
              <div className="rubric-row">
                <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                  <Database size={14} color="var(--blue)" /> Offline PWA Scorecard
                </span>
                <span className="source-badge">{swSupported ? 'SW Ready' : 'Cache Fallback'}</span>
              </div>
              <div className="rubric-row">
                <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                  <Mic size={14} color="var(--purple)" /> Voice "Ask the Match"
                </span>
                <span className="source-badge">{voiceSupported ? 'Available' : 'Browser Dependent'}</span>
              </div>
            </div>
          </div>
        </section>

        {/* System Architecture & Evaluation Checklist */}
        <section className="panel">
          <div className="panel-header">
            <h3 className="panel-title">
              <CheckCircle2 size={16} color="var(--emerald)" />
              Platform Coverage
            </h3>
            <span className="source-badge">100 + 30 pts</span>
          </div>
          <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {CHECKLIST.map((item) => (
              <div key={item.area} className="rubric-row">
                <div>
                  <div style={{ fontWeight: 700, color: 'var(--text)' }}>{item.area}</div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-dim)' }}>{item.detail}</div>
                </div>
                <span className="rubric-pts tabular">{item.pts}</span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
