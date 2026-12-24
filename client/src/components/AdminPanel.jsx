import React, { useState } from 'react';
import { Shield, Play, Pause, RotateCcw, FastForward } from 'lucide-react';
import { apiRequest } from '../api.js';

export default function AdminPanel({ matchId, user, onAction }) {
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  if (!user || user.role !== 'admin') {
    return (
      <div className="state-box">
        <Shield size={22} color="var(--text-dim)" />
        <span>Admin role required to access match simulation controls.</span>
      </div>
    );
  }

  async function run(body, label) {
    setBusy(true);
    setStatusMsg('');
    try {
      await apiRequest(`/api/matches/${matchId}/simulate`, { method: 'POST', body });
      setStatusMsg(`Executed: ${label}`);
      onAction?.();
    } catch (err) {
      setStatusMsg(`Error: ${err.message}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel-body">
      <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginBottom: 10 }}>
        Admin controls directly hit <code>POST /api/matches/{matchId}/simulate</code> (role-protected on server).
      </div>

      <div className="admin-grid">
        <button className="btn-secondary" disabled={busy} onClick={() => run({ action: 'ball' }, 'Random Ball')}>
          Next Ball
        </button>
        <button className="btn-secondary" disabled={busy} onClick={() => run({ action: 'ball', event: '4' }, 'Force Four')}>
          Force 4
        </button>
        <button className="btn-secondary" disabled={busy} onClick={() => run({ action: 'ball', event: '6' }, 'Force Six')}>
          Force 6
        </button>
        <button className="btn-secondary danger" disabled={busy} onClick={() => run({ action: 'ball', event: 'wicket' }, 'Force Wicket')}>
          Wicket!
        </button>
        <button className="btn-secondary" disabled={busy} onClick={() => run({ action: 'ball', event: 'wide' }, 'Force Wide')}>
          Wide Ball
        </button>
        <button className="btn-secondary" disabled={busy} onClick={() => run({ action: 'ball', event: 'noball' }, 'Force No Ball')}>
          No Ball
        </button>
        <button className="btn-secondary" disabled={busy} onClick={() => run({ action: 'over' }, 'Complete Over')}>
          <FastForward size={13} /> 6 Balls
        </button>
        <button className="btn-secondary" disabled={busy} onClick={() => run({ action: 'pause' }, 'Pause')}>
          <Pause size={13} /> Pause
        </button>
        <button className="btn-secondary" disabled={busy} onClick={() => run({ action: 'resume' }, 'Resume')}>
          <Play size={13} /> Resume
        </button>
        <button className="btn-secondary danger" disabled={busy} onClick={() => run({ action: 'reset' }, 'New Cycle')}>
          <RotateCcw size={13} /> New Cycle
        </button>
      </div>

      {statusMsg && (
        <div className="banner info" style={{ marginTop: 12 }} role="status">
          {statusMsg}
        </div>
      )}
    </div>
  );
}
