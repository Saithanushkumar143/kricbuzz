import React, { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  BellOff,
  Gauge,
  Home,
  LogOut,
  MessageSquare,
  Moon,
  Search,
  Sparkles,
  Sun,
  Target,
  Trophy,
  User,
  X
} from 'lucide-react';
import { apiRequest, cacheMatchSnapshot, getCachedMatchSnapshot, getStoredToken, getStoredUser, storeAuth } from './api.js';
import { useMatchSocket } from './useMatchSocket.js';
import { usePushAlerts } from './usePushAlerts.js';
import MatchesDirectoryView from './components/MatchesDirectoryView.jsx';
import SeriesView from './components/SeriesView.jsx';
import LiveMatchCrexView from './components/LiveMatchCrexView.jsx';
import PredictionsPanel from './components/PredictionsPanel.jsx';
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
    document.documentElement.setAttribute('data-theme', theme);
    try { localStorage.setItem(THEME_KEY, theme); } catch { /* ignore */ }
  }, [theme]);

  // Bottom dock section (EXACTLY 3 options): 'matches' | 'series' | 'hub'
  // Secondary/opened screens: 'live' | 'predict' | 'ask'
  const [section, setSection] = useState('matches');
  // Matches directory sub-tab: 'live' | 'for_you' | 'upcoming' | 'finished'
  const [dirTab, setDirTab] = useState('for_you');
  // Live match sub-tab: 'live' | 'commentary' | 'scorecard' | 'graphs' | 'predict' | 'ask'
  const [liveSubTab, setLiveSubTab] = useState('live');
  // Active match source: 'real' | 'sim'
  const [activeKind, setActiveKind] = useState('real');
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

  // Interactive sim data
  const [simMatches, setSimMatches] = useState([]);
  const [matchId, setMatchId] = useState('demo');
  const [scorecard, setScorecard] = useState(null);
  const [balls, setBalls] = useState([]);
  const [initialSince, setInitialSince] = useState(0);
  const [chatMessages, setChatMessages] = useState([]);
  const [leaderboard, setLeaderboard] = useState([]);
  const [predictionData, setPredictionData] = useState(null);
  const [summaries, setSummaries] = useState([]);
  const [simLoading, setSimLoading] = useState(true);
  const [simError, setSimError] = useState('');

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
      setWorldData((curr) => curr || { matches: [], liveConnected: false, error: `Could not load live API (${err.message}).` });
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

  // Low-latency real-match WebSocket push (beats TV telecast!) + visibility-aware fallback poll
  useEffect(() => {
    if (!selectedRealId || section !== 'live' || activeKind !== 'real') return undefined;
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
              showToast(`${s ? `${s.battingShort} ${s.runs}-${s.wickets}` : ''} · ${msg.delta.ballEvent}`, 2500);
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
  }, [section, activeKind, selectedRealId, fetchRealMatchDetail, showToast]);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) return;
    apiRequest('/api/auth/me')
      .then((res) => { setUser(res.user); storeAuth(token, res.user); })
      .catch(() => { setUser(null); storeAuth('', null); });
  }, []);

  const refreshMatchExtras = useCallback(async (targetId) => {
    try {
      const [lb, pred, sum] = await Promise.all([
        apiRequest(`/api/matches/${targetId}/leaderboard`),
        apiRequest(`/api/matches/${targetId}/predictions`),
        apiRequest(`/api/matches/${targetId}/summaries`)
      ]);
      setLeaderboard(lb.leaderboard || []);
      setPredictionData(pred);
      setSummaries(sum.summaries || []);
    } catch { /* ignore */ }
  }, []);

  const loadSimMatch = useCallback(async (targetId) => {
    setSimLoading(true);
    setSimError('');
    try {
      const [mRes, dRes, bRes, cRes, lbRes, pRes] = await Promise.all([
        apiRequest('/api/matches'),
        apiRequest(`/api/matches/${targetId}`),
        apiRequest(`/api/matches/${targetId}/balls?since=0&limit=500`),
        apiRequest(`/api/matches/${targetId}/chat?limit=50`),
        apiRequest(`/api/matches/${targetId}/leaderboard`),
        apiRequest(`/api/matches/${targetId}/predictions`)
      ]);
      setSimMatches(mRes.matches || []);
      setScorecard(dRes.scorecard);
      setSummaries(dRes.summaries || []);
      const fetched = bRes.balls || [];
      setBalls(fetched);
      setInitialSince(fetched.length > 0 ? fetched[fetched.length - 1].seq : dRes.scorecard?.lastSeq || 0);
      setChatMessages(cRes.messages || []);
      setLeaderboard(lbRes.leaderboard || []);
      setPredictionData(pRes);
      cacheMatchSnapshot(targetId, { scorecard: dRes.scorecard, balls: fetched.slice(-60), summaries: dRes.summaries || [], leaderboard: lbRes.leaderboard || [] });
    } catch (err) {
      const cached = getCachedMatchSnapshot(targetId);
      if (cached?.payload) {
        setScorecard(cached.payload.scorecard);
        setBalls(cached.payload.balls || []);
        setSummaries(cached.payload.summaries || []);
        setLeaderboard(cached.payload.leaderboard || []);
      } else {
        setSimError(err.message);
      }
    } finally {
      setSimLoading(false);
    }
  }, []);

  useEffect(() => { loadSimMatch(matchId); }, [matchId, loadSimMatch]);
  useEffect(() => { refreshMatchExtras(matchId); }, [user, matchId, refreshMatchExtras]);
  useEffect(() => {
    const t = setInterval(() => {
      apiRequest('/api/matches').then((r) => setSimMatches(r.matches || [])).catch(() => {});
    }, 10_000);
    return () => clearInterval(t);
  }, []);

  const refreshScorecardDetail = useCallback((targetId) => {
    apiRequest(`/api/matches/${targetId}`).then((r) => { setScorecard(r.scorecard); setSummaries(r.summaries || []); }).catch(() => {});
  }, []);

  const socket = useMatchSocket(matchId, initialSince, {
    onBall: (ball) => {
      setBalls((prev) => prev.some((b) => b.seq === ball.seq) ? prev : [...prev, ball].sort((a, b) => a.seq - b.seq).slice(-200));
      if (ball.scorecard) setScorecard((prev) => ({ ...(prev || {}), ...ball.scorecard, lastSeq: ball.seq }));
      if (ball.isWicket && !ball.replayed) pushAlerts.notifyWicket(ball);
      if (ball.isLegal && ball.legalBallNum % 6 === 0) refreshMatchExtras(matchId);
      if (!ball.replayed) refreshScorecardDetail(matchId);
    },
    onCommentary: (ev) => {
      setBalls((prev) => prev.map((b) => b.seq === ev.seq ? { ...b, commentary: ev.commentary, commentarySource: ev.source } : b));
    },
    onChat: (msg) => {
      setChatMessages((prev) => prev.some((m) => m.id === msg.id) ? prev : [...prev, msg].slice(-100));
    },
    onLeaderboard: (lb) => setLeaderboard(lb || []),
    onPredictionScored: (ev) => { refreshMatchExtras(matchId); showToast(`Over ${ev.over} scored (${ev.actualRuns} runs)!`); },
    onInningsSummary: (data) => {
      if (!data) return;
      setSummaries((prev) => [...prev.filter((s) => !(s.cycle === data.cycle && s.innings === data.innings)), data].sort((a, b) => a.innings - b.innings));
    },
    onCycleReset: (ev) => { setScorecard(ev.scorecard); setSummaries([]); refreshMatchExtras(matchId); }
  });

  const liveCount = (worldData?.matches || []).filter((m) => m.state === 'live').length + simMatches.filter((m) => m.status !== 'completed').length;

  function openRealMatch(id) {
    setSelectedRealId(id);
    setActiveKind('real');
    setLiveSubTab('live');
    setSection('live');
  }

  function openSimMatch(id) {
    setMatchId(id);
    setActiveKind('sim');
    setLiveSubTab('live');
    setSection('live');
  }

  return (
    <div className="crex-shell">
      <a href="#main-content" className="skip-link">Skip to live scores</a>

      {/* STICKY HEADER + UNDERLINED SUB-NAVIGATION */}
      <div className="crex-sticky">
        <header className="crex-topbar">
          <button type="button" className="crex-brand" onClick={() => setSection('matches')}>
            <span className="crex-logo-box" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none">
                <rect x="6" y="4" width="2.4" height="16" rx="1" fill="#0f172a" />
                <rect x="10.8" y="4" width="2.4" height="16" rx="1" fill="#0f172a" />
                <rect x="15.6" y="4" width="2.4" height="16" rx="1" fill="#0f172a" />
                <rect x="6" y="3.5" width="12" height="2.2" rx="1" fill="#dc2626" />
              </svg>
            </span>
            <span>KRIKBUZZ</span>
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

        {/* CONTEXTUAL UNDERLINED SUB-NAVIGATION BAR */}
        {section === 'matches' && (
          <nav className="crex-subnav" aria-label="Match filters">
            {[
              { id: 'live', label: `Live (${liveCount})` },
              { id: 'for_you', label: 'For you' },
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
              { id: 'commentary', label: 'Commentary' },
              { id: 'scorecard', label: 'Scorecard' },
              { id: 'graphs', label: 'Graphs' },
              { id: 'predict', label: 'Predict' },
              { id: 'ask', label: 'Ask AI' }
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                className={`crex-subtab sky-underline ${liveSubTab === t.id ? 'active' : ''}`}
                onClick={() => {
                  if (t.id === 'scorecard' && activeKind === 'real') {
                    setActiveKind('sim');
                  }
                  setLiveSubTab(t.id);
                }}
              >
                {t.label}
              </button>
            ))}
          </nav>
        )}
      </div>

      {/* MAIN CONTENT */}
      <main id="main-content" className="crex-main">
        {section === 'series' && (
          <SeriesView
            worldData={worldData}
            simMatches={simMatches}
            searchQuery={searchQuery}
            onSelectRealMatch={openRealMatch}
            onSelectSimMatch={openSimMatch}
          />
        )}

        {section === 'matches' && (
          <MatchesDirectoryView
            worldData={worldData}
            worldLoading={worldLoading}
            simMatches={simMatches}
            activeTab={dirTab}
            searchQuery={searchQuery}
            onSelectRealMatch={openRealMatch}
            onSelectSimMatch={openSimMatch}
            onRefresh={() => fetchWorldMatches(true)}
            pushAlerts={pushAlerts}
          />
        )}

        {section === 'live' && (
          <LiveMatchCrexView
            kind={activeKind}
            subTab={liveSubTab}
            onChangeSubTab={setLiveSubTab}
            realDetail={realDetail}
            realLoading={realLoading}
            realError={realError}
            lastPollSec={lastPollSec}
            onRefreshReal={() => fetchRealMatchDetail(selectedRealId, true)}
            simMatchId={matchId}
            simScorecard={scorecard}
            simBalls={balls}
            simLoading={simLoading}
            simError={simError}
            simSummaries={summaries}
            user={user}
            predictionData={predictionData}
            leaderboard={leaderboard}
            onPredictionSubmitted={() => refreshMatchExtras(matchId)}
            onRequireAuth={() => setAuthModalOpen(true)}
          />
        )}

        {section === 'predict' && (
          <PredictionsPanel
            matchId={matchId}
            user={user}
            predictionData={predictionData}
            leaderboard={leaderboard}
            onPredictionSubmitted={() => refreshMatchExtras(matchId)}
            onRequireAuth={() => setAuthModalOpen(true)}
          />
        )}

        {section === 'ask' && (
          <div className="panel">
            <div className="panel-header">
              <h3 className="panel-title"><Sparkles size={16} color="var(--purple)" /> Ask the Match AI</h3>
              <span className="source-badge">Zero Invented Stats</span>
            </div>
            <AskMatchPanel matchId={matchId} />
          </div>
        )}

        {section === 'hub' && (
          <LiveHubPanel
            matchId={matchId}
            user={user}
            socket={socket}
            pushAlerts={pushAlerts}
            onAction={() => refreshScorecardDetail(matchId)}
            onRequireAuth={() => setAuthModalOpen(true)}
            onOpenPredict={() => setSection('predict')}
            onOpenAsk={() => setSection('ask')}
          />
        )}
      </main>

      {/* FLOATING "DISCUSS" PILL */}
      <button type="button" className="discuss-fab" onClick={() => setDiscussOpen(true)} aria-label="Open fan chat discussion">
        <MessageSquare size={17} />
        <span>Discuss</span>
      </button>

      {/* DISCUSS SLIDE-OVER FAN CHAT DRAWER */}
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
              matchId={matchId}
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
              (item.id === 'hub' && (section === 'predict' || section === 'ask'));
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
