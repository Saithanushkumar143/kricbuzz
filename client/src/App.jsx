import React, { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  BellOff,
  Gauge,
  Home,
  LogOut,
  MessageCircleQuestion,
  MessageSquare,
  Moon,
  Search,
  Sun,
  Trophy,
  User,
  X
} from 'lucide-react';
import { apiRequest, getStoredToken, getStoredUser, storeAuth } from './api.js';
import { useMatchSocket } from './useMatchSocket.js';
import { usePushAlerts } from './usePushAlerts.js';
import MatchesDirectoryView from './components/MatchesDirectoryView.jsx';
import SeriesView from './components/SeriesView.jsx';
import LiveMatchCrexView from './components/LiveMatchCrexView.jsx';
import ChatPanel from './components/ChatPanel.jsx';
import AskMatchPanel from './components/AskMatchPanel.jsx';
import LiveHubPanel from './components/LiveHubPanel.jsx';
import AuthModal from './components/AuthModal.jsx';

const THEME_KEY = 'krikbuzz_crex_theme';

export default function App() {
  const [theme, setTheme] = useState(() => {
    try { return localStorage.getItem(THEME_KEY) || 'dark'; } catch { return 'dark'; }
  });

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme-switching', '');
    root.setAttribute('data-theme', theme);
    try { localStorage.setItem(THEME_KEY, theme); } catch { /* ignore */ }
    const raf = requestAnimationFrame(() => {
      requestAnimationFrame(() => root.removeAttribute('data-theme-switching'));
    });
    return () => {
      cancelAnimationFrame(raf);
      root.removeAttribute('data-theme-switching');
    };
  }, [theme]);

  // Bottom dock (EXACTLY 3 options): 'matches' | 'series' | 'hub'
  // Inner views: 'live' | 'ask'
  const [section, setSection] = useState('matches');
  const [dirTab, setDirTab] = useState('for_you');
  const [liveSubTab, setLiveSubTab] = useState('live');
  const [searchQuery, setSearchQuery] = useState('');
  const [discussOpen, setDiscussOpen] = useState(false);

  // Real world live data
  const [worldData, setWorldData] = useState(null);
  const [worldLoading, setWorldLoading] = useState(true);
  const [selectedRealId, setSelectedRealId] = useState('');
  const [realDetail, setRealDetail] = useState(null);
  const [realLoading, setRealLoading] = useState(false);
  const [realError, setRealError] = useState('');
  const [lastPollMs, setLastPollMs] = useState(Date.now());
  const [lastPollSec, setLastPollSec] = useState(0);

  // Live fan chat & floating reaction bubbles
  const chatRoomId = 'demo';
  const [chatMessages, setChatMessages] = useState([]);
  const [incomingReaction, setIncomingReaction] = useState(null);

  const [user, setUser] = useState(() => getStoredUser());
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [toast, setToast] = useState(null);
  const pushAlerts = usePushAlerts();

  const showToast = useCallback((message, duration = 3200) => {
    setToast(message);
    window.clearTimeout(window.__kbToastTimer);
    window.__kbToastTimer = window.setTimeout(() => setToast(null), duration);
  }, []);

  useEffect(() => {
    const t = setInterval(() => setLastPollSec(Math.max(0, Math.floor((Date.now() - lastPollMs) / 1000))), 1000);
    return () => clearInterval(t);
  }, [lastPollMs]);

  const fetchWorldMatches = useCallback(async (force = false) => {
    setWorldLoading(true);
    try {
      const data = await apiRequest(`/api/world-matches${force ? '?refresh=true' : ''}`);
      setWorldData(data);
      if (Array.isArray(data.matches) && data.matches.length > 0) {
        setSelectedRealId((curr) => curr || data.matches[0].id);
      }
    } catch (err) {
      setWorldData((curr) => curr || { matches: [], liveConnected: false, error: `Could not load live feed (${err.message}).` });
    } finally {
      setWorldLoading(false);
    }
  }, []);

  const fetchRealMatchDetail = useCallback(async (id, force = false) => {
    if (!id) return;
    setRealLoading(true);
    setRealError('');
    try {
      const res = await apiRequest(`/api/world-matches/${encodeURIComponent(id)}${force ? '?refresh=true' : ''}`);
      setRealDetail(res.match);
      setLastPollMs(Date.now());
      setLastPollSec(0);
    } catch (err) {
      setRealError(err.message || 'Unable to fetch live match');
    } finally {
      setRealLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchWorldMatches(false);
    const t = setInterval(() => fetchWorldMatches(false), 30_000);
    return () => clearInterval(t);
  }, [fetchWorldMatches]);

  // Low-latency WebSocket push for active real match + visibility-aware fallback poll
  useEffect(() => {
    if (!selectedRealId || section !== 'live') return undefined;
    fetchRealMatchDetail(selectedRealId, false);

    let ws = null;
    try {
      const customWs = (import.meta.env.VITE_WS_URL || '').replace(/\/$/, '');
      const customApi = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
      const wsBase = customWs
        ? customWs
        : customApi
        ? customApi.replace(/^http/i, 'ws')
        : `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}`;
      ws = new WebSocket(`${wsBase}/ws?matchId=${encodeURIComponent(`real:${selectedRealId}`)}`);
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if ((msg.type === 'real_match_snapshot' || msg.type === 'real_match_update') && msg.match) {
            setRealDetail(msg.match);
            setLastPollMs(Date.now());
            setLastPollSec(0);
            if (msg.type === 'real_match_update' && msg.delta?.ballEvent) {
              const s = msg.match.activeInnings;
              const scoreLabel = s ? `${s.battingShort} ${s.runs}-${s.wickets} — ` : '';
              showToast(`${scoreLabel}${msg.delta.ballEvent}`, 2500);
              if (msg.delta.wicketDiff > 0) {
                pushAlerts.notifyWicket({
                  seq: Date.now(),
                  scoreRuns: s?.runs ?? 0,
                  scoreWickets: s?.wickets ?? 0,
                  oversDisplay: s?.overs || '',
                  batter: s?.battingTeam || 'Wicket',
                  description: msg.match.status || 'Wicket fell!'
                });
              }
            }
          }
        } catch { /* ignore */ }
      };
    } catch { /* fallback polling handles serverless */ }

    const t = setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchRealMatchDetail(selectedRealId, false);
      }
    }, 4_000);

    return () => {
      clearInterval(t);
      if (ws) {
        ws.onclose = null;
        ws.close();
      }
    };
  }, [section, selectedRealId, fetchRealMatchDetail, showToast, pushAlerts]);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) return;
    apiRequest('/api/auth/me')
      .then((res) => { setUser(res.user); storeAuth(token, res.user); })
      .catch(() => { setUser(null); storeAuth('', null); });
  }, []);

  useEffect(() => {
    apiRequest(`/api/matches/${chatRoomId}/chat?limit=50`)
      .then((r) => setChatMessages(r.messages || []))
      .catch(() => {});
  }, [chatRoomId]);

  const socket = useMatchSocket(chatRoomId, 0, {
    onChat: (msg) => {
      setChatMessages((prev) => prev.some((m) => m.id === msg.id) ? prev : [...prev, msg].slice(-100));
    },
    onReaction: (ev) => {
      setIncomingReaction(ev);
    }
  });

  const liveCount = (worldData?.matches || []).filter((m) => m.state === 'live').length;

  function openRealMatch(id) {
    setSelectedRealId(id);
    setLiveSubTab('live');
    setSection('live');
  }

  return (
    <div className="crex-shell">
      <a href="#main-content" className="skip-link">Skip to live scores</a>

      <div className="crex-sticky">
        <header className="crex-topbar">
          <button type="button" className="crex-brand" onClick={() => setSection('matches')}>
            <span className="crex-logo-box" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none">
                <rect x="6" y="5" width="2.4" height="15" rx="1" fill="#04130d" />
                <rect x="10.8" y="5" width="2.4" height="15" rx="1" fill="#04130d" />
                <rect x="15.6" y="5" width="2.4" height="15" rx="1" fill="#04130d" />
                <rect x="6" y="3.5" width="12" height="2.2" rx="1" fill="#fbcf58" />
              </svg>
            </span>
            <span>Krikbuzz</span>
          </button>

          <div className="crex-topbar-right">
            {(section === 'matches' || section === 'series') && (
              <label className="crex-search-pill">
                <Search size={14} aria-hidden="true" />
                <input
                  type="search"
                  placeholder="Search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  aria-label="Search matches"
                />
              </label>
            )}

            <button
              type="button"
              className="crex-icon-btn"
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-label="Toggle theme"
            >
              {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
            </button>

            {pushAlerts.supported && (
              <button
                type="button"
                className={`crex-icon-btn ${pushAlerts.enabled ? 'active' : ''}`}
                onClick={async () => {
                  const on = await pushAlerts.toggle();
                  showToast(on ? 'Wicket alerts ON' : 'Wicket alerts OFF');
                }}
                aria-label="Toggle wicket alerts"
              >
                {pushAlerts.enabled ? <Bell size={15} /> : <BellOff size={15} />}
              </button>
            )}

            {user ? (
              <button
                type="button"
                className="crex-icon-btn"
                onClick={() => { storeAuth('', null); setUser(null); showToast('Signed out'); }}
                title={`${user.name} (${user.role}) — click to sign out`}
                aria-label="Sign out"
              >
                <LogOut size={15} />
              </button>
            ) : (
              <button type="button" className="crex-auth-pill" onClick={() => setAuthModalOpen(true)}>
                <User size={13} /> Sign In
              </button>
            )}
          </div>
        </header>

        {section === 'matches' && (
          <nav className="crex-subnav" aria-label="Match filters">
            {[
              { id: 'live', label: `Live (${liveCount})` },
              { id: 'for_you', label: 'All' },
              { id: 'upcoming', label: 'Upcoming' },
              { id: 'finished', label: 'Finished' }
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                className={`crex-subtab ${dirTab === t.id ? 'active' : ''}`}
                onClick={() => setDirTab(t.id)}
              >
                {t.label}
              </button>
            ))}
          </nav>
        )}

        {section === 'live' && (
          <nav className="crex-subnav" aria-label="Live match views">
            {[
              { id: 'live', label: 'Live' },
              { id: 'graphs', label: 'Graphs' },
              { id: 'ask', label: 'Match Q&A' }
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                className={`crex-subtab sky-underline ${liveSubTab === t.id ? 'active' : ''}`}
                onClick={() => setLiveSubTab(t.id)}
              >
                {t.label}
              </button>
            ))}
          </nav>
        )}
      </div>

      <main id="main-content" className="crex-main">
        {section === 'matches' && (
          <MatchesDirectoryView
            worldData={worldData}
            worldLoading={worldLoading}
            activeTab={dirTab}
            searchQuery={searchQuery}
            onSelectRealMatch={openRealMatch}
            onRefresh={() => fetchWorldMatches(true)}
            pushAlerts={pushAlerts}
          />
        )}

        {section === 'series' && (
          <SeriesView
            worldData={worldData}
            searchQuery={searchQuery}
            onSelectRealMatch={openRealMatch}
          />
        )}

        {section === 'live' && (
          <LiveMatchCrexView
            subTab={liveSubTab}
            onChangeSubTab={setLiveSubTab}
            realDetail={realDetail}
            realLoading={realLoading}
            realError={realError}
            lastPollSec={lastPollSec}
            onRefreshReal={() => fetchRealMatchDetail(selectedRealId, true)}
          />
        )}

        {section === 'ask' && (
          <div className="panel">
            <div className="panel-header">
              <h3 className="panel-title">
                <MessageCircleQuestion size={16} color="var(--sky)" /> Match Q&A
              </h3>
              <span className="source-badge">Live Match Data</span>
            </div>
            <AskMatchPanel matchId={selectedRealId || chatRoomId} isReal={Boolean(selectedRealId)} />
          </div>
        )}

        {section === 'hub' && (
          <LiveHubPanel
            matchId={chatRoomId}
            user={user}
            messages={chatMessages}
            onMessageSent={(msg) => setChatMessages((prev) => prev.some((m) => m.id === msg.id) ? prev : [...prev, msg])}
            onRequireAuth={() => setAuthModalOpen(true)}
            socket={socket}
            incomingReaction={incomingReaction}
            pushAlerts={pushAlerts}
            onOpenAsk={() => setSection('ask')}
          />
        )}
      </main>

      <button type="button" className="discuss-fab" onClick={() => setDiscussOpen(true)} aria-label="Open fan chat discussion">
        <MessageSquare size={17} />
        <span>Discuss</span>
      </button>

      {discussOpen && (
        <div className="drawer-backdrop" onClick={() => setDiscussOpen(false)}>
          <div className="drawer-sheet" role="dialog" aria-modal="true" aria-label="Fan Chat Discussion" onClick={(e) => e.stopPropagation()}>
            <div className="panel-header">
              <h3 className="panel-title">
                <MessageSquare size={16} color="var(--sky)" />
                Fan Discuss ({chatMessages.length})
              </h3>
              <button type="button" className="crex-icon-btn" onClick={() => setDiscussOpen(false)} aria-label="Close chat">
                <X size={16} />
              </button>
            </div>
            <ChatPanel
              matchId={chatRoomId}
              user={user}
              messages={chatMessages}
              onMessageSent={(msg) => setChatMessages((prev) => prev.some((m) => m.id === msg.id) ? prev : [...prev, msg])}
              onRequireAuth={() => setAuthModalOpen(true)}
            />
          </div>
        </div>
      )}

      {/* BOTTOM NAVIGATION BAR — EXACTLY 3 OPTIONS: Matches, Series, Hub */}
      <nav className="crex-bottom-nav" aria-label="Main navigation">
        <div className="crex-bottom-inner">
          {[
            { id: 'matches', label: 'Matches', icon: Home, dot: liveCount > 0 },
            { id: 'series', label: 'Series', icon: Trophy },
            { id: 'hub', label: 'Hub', icon: Gauge }
          ].map((item) => {
            const Icon = item.icon;
            const active =
              section === item.id ||
              (item.id === 'matches' && section === 'live') ||
              (item.id === 'hub' && section === 'ask');
            return (
              <button
                key={item.id}
                type="button"
                className={`crex-dock-btn ${active ? 'active' : ''}`}
                onClick={() => setSection(item.id)}
              >
                <span className="crex-dock-icon">
                  <Icon size={18} />
                  {item.dot && <span className="dock-badge" aria-hidden="true" />}
                </span>
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onAuthSuccess={(token, nextUser) => {
          storeAuth(token, nextUser);
          setUser(nextUser);
          showToast(`Welcome, ${nextUser.name}!`);
        }}
      />

      {toast && <div className="toast" role="status" aria-live="polite">{toast}</div>}
    </div>
  );
}
