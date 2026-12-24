import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  Bell,
  BellOff,
  Gauge,
  Globe,
  LogOut,
  MessageSquare,
  Moon,
  Sparkles,
  Sun,
  Target,
  Trophy,
  User,
  WifiOff
} from 'lucide-react';
import { apiRequest, cacheMatchSnapshot, getCachedMatchSnapshot, getStoredToken, getStoredUser, storeAuth } from './api.js';
import { useMatchSocket } from './useMatchSocket.js';
import { usePushAlerts } from './usePushAlerts.js';
import WorldMatchesBar from './components/WorldMatchesBar.jsx';
import RealMatchView from './components/RealMatchView.jsx';
import ScorecardHeader from './components/ScorecardHeader.jsx';
import LiveFeed from './components/LiveFeed.jsx';
import PredictionsPanel from './components/PredictionsPanel.jsx';
import ChatPanel from './components/ChatPanel.jsx';
import AskMatchPanel from './components/AskMatchPanel.jsx';
import StatsPanel from './components/StatsPanel.jsx';
import LiveHubPanel from './components/LiveHubPanel.jsx';
import AuthModal from './components/AuthModal.jsx';

const THEME_KEY = 'krikbuzz_theme';

export default function App() {
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem(THEME_KEY) || 'light';
    } catch {
      return 'light';
    }
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // ignore
    }
  }, [theme]);

  // Top-level section navigation: 'centre' | 'predict' | 'chat' | 'ask' | 'scorecard' | 'hub'
  const [section, setSection] = useState('centre');
  // Match centre data source: 'real' (live ESPNcricinfo) | 'sim' (interactive demo match)
  const [viewMode, setViewMode] = useState('real');
  // Ask AI sub-source toggle: 'real' | 'sim'
  const [askSource, setAskSource] = useState('sim');

  // Real world live match state
  const [worldData, setWorldData] = useState(null);
  const [worldLoading, setWorldLoading] = useState(true);
  const [selectedRealId, setSelectedRealId] = useState('');
  const [realDetail, setRealDetail] = useState(null);
  const [realDetailLoading, setRealDetailLoading] = useState(false);
  const [realDetailError, setRealDetailError] = useState('');
  const [lastPollMs, setLastPollMs] = useState(Date.now());
  const [lastPollSec, setLastPollSec] = useState(0);

  // Interactive demo simulation state
  const [matches, setMatches] = useState([]);
  const [matchId, setMatchId] = useState('demo');
  const [scorecard, setScorecard] = useState(null);
  const [balls, setBalls] = useState([]);
  const [initialSince, setInitialSince] = useState(0);
  const [chatMessages, setChatMessages] = useState([]);
  const [leaderboard, setLeaderboard] = useState([]);
  const [predictionData, setPredictionData] = useState(null);
  const [summaries, setSummaries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [offlineFallback, setOfflineFallback] = useState(false);

  const [user, setUser] = useState(() => getStoredUser());
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [toast, setToast] = useState(null);
  const pushAlerts = usePushAlerts();

  const showToast = useCallback((message, duration = 3500) => {
    setToast(message);
    window.clearTimeout(window.__kbToastTimer);
    window.__kbToastTimer = window.setTimeout(() => setToast(null), duration);
  }, []);

  useEffect(() => {
    const t = setInterval(() => {
      setLastPollSec(Math.max(0, Math.floor((Date.now() - lastPollMs) / 1000)));
    }, 1000);
    return () => clearInterval(t);
  }, [lastPollMs]);

  const fetchWorldMatches = useCallback(async (force = false) => {
    setWorldLoading(true);
    try {
      const data = await apiRequest(`/api/world-matches${force ? '?refresh=true' : ''}`);
      setWorldData(data);
      if (Array.isArray(data.matches) && data.matches.length > 0) {
        setSelectedRealId((curr) => curr || data.matches[0].id);
        setAskSource((curr) => (curr === 'sim' && !selectedRealId ? 'real' : curr));
      } else if (!data.liveConnected) {
        setViewMode((curr) => (curr === 'real' && !selectedRealId ? 'sim' : curr));
      }
    } catch {
      // ignore
    } finally {
      setWorldLoading(false);
    }
  }, [selectedRealId]);

  const fetchRealMatchDetail = useCallback(async (id, force = false) => {
    if (!id) return;
    setRealDetailLoading(true);
    setRealDetailError('');
    try {
      const res = await apiRequest(`/api/world-matches/${encodeURIComponent(id)}${force ? '?refresh=true' : ''}`);
      setRealDetail(res.match);
      setLastPollMs(Date.now());
      setLastPollSec(0);
    } catch (err) {
      setRealDetailError(err.message || 'Could not fetch live match details');
    } finally {
      setRealDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchWorldMatches(false);
    const t = setInterval(() => fetchWorldMatches(false), 30_000);
    return () => clearInterval(t);
  }, [fetchWorldMatches]);

  useEffect(() => {
    if (!selectedRealId) return undefined;
    if (viewMode !== 'real' && section !== 'ask') return undefined;
    fetchRealMatchDetail(selectedRealId, false);
    const t = setInterval(() => fetchRealMatchDetail(selectedRealId, false), 8_000);
    return () => clearInterval(t);
  }, [viewMode, section, selectedRealId, fetchRealMatchDetail]);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) return;
    apiRequest('/api/auth/me')
      .then((res) => {
        setUser(res.user);
        storeAuth(token, res.user);
      })
      .catch(() => {
        setUser(null);
        storeAuth('', null);
      });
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
    } catch {
      // ignore
    }
  }, []);

  const loadMatch = useCallback(async (targetId) => {
    setLoading(true);
    setLoadError('');
    setOfflineFallback(false);
    try {
      const [matchesRes, detailRes, ballsRes, chatRes, lbRes, predRes] = await Promise.all([
        apiRequest('/api/matches'),
        apiRequest(`/api/matches/${targetId}`),
        apiRequest(`/api/matches/${targetId}/balls?since=0&limit=500`),
        apiRequest(`/api/matches/${targetId}/chat?limit=50`),
        apiRequest(`/api/matches/${targetId}/leaderboard`),
        apiRequest(`/api/matches/${targetId}/predictions`)
      ]);

      setMatches(matchesRes.matches || []);
      setScorecard(detailRes.scorecard);
      setSummaries(detailRes.summaries || []);
      const fetchedBalls = ballsRes.balls || [];
      setBalls(fetchedBalls);
      const lastSeq = fetchedBalls.length > 0 ? fetchedBalls[fetchedBalls.length - 1].seq : detailRes.scorecard?.lastSeq || 0;
      setInitialSince(lastSeq);
      setChatMessages(chatRes.messages || []);
      setLeaderboard(lbRes.leaderboard || []);
      setPredictionData(predRes);

      cacheMatchSnapshot(targetId, {
        scorecard: detailRes.scorecard,
        balls: fetchedBalls.slice(-60),
        summaries: detailRes.summaries || [],
        leaderboard: lbRes.leaderboard || []
      });
    } catch (err) {
      const cached = getCachedMatchSnapshot(targetId);
      if (cached?.payload) {
        setScorecard(cached.payload.scorecard);
        setBalls(cached.payload.balls || []);
        setSummaries(cached.payload.summaries || []);
        setLeaderboard(cached.payload.leaderboard || []);
        setOfflineFallback(true);
        setLoadError('');
      } else {
        setLoadError(err.message || 'Unable to load match data.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMatch(matchId);
  }, [matchId, loadMatch]);

  useEffect(() => {
    refreshMatchExtras(matchId);
  }, [user, matchId, refreshMatchExtras]);

  useEffect(() => {
    const t = setInterval(() => {
      apiRequest('/api/matches')
        .then((res) => setMatches(res.matches || []))
        .catch(() => {});
    }, 10_000);
    return () => clearInterval(t);
  }, []);

  const refreshScorecardDetail = useCallback((targetId) => {
    apiRequest(`/api/matches/${targetId}`)
      .then((res) => {
        setScorecard(res.scorecard);
        setSummaries(res.summaries || []);
      })
      .catch(() => {});
  }, []);

  const socket = useMatchSocket(matchId, initialSince, {
    onBall: (ball) => {
      setBalls((prev) => {
        if (prev.some((b) => b.seq === ball.seq)) return prev;
        return [...prev, ball].sort((a, b) => a.seq - b.seq).slice(-200);
      });

      if (ball.scorecard) {
        setScorecard((prev) => ({ ...(prev || {}), ...ball.scorecard, lastSeq: ball.seq }));
      }

      if (viewMode === 'sim' || section !== 'centre') {
        if (ball.isWicket) {
          showToast(`WICKET! ${ball.dismissedBatter || ball.batter} out · ${ball.scoreRuns}/${ball.scoreWickets}`);
          if (!ball.replayed) pushAlerts.notifyWicket(ball);
        }
      }

      if (ball.isLegal && ball.legalBallNum % 6 === 0) {
        refreshMatchExtras(matchId);
      }
      if (!ball.replayed) {
        refreshScorecardDetail(matchId);
      }
    },

    onCommentary: (ev) => {
      setBalls((prev) =>
        prev.map((b) => (b.seq === ev.seq ? { ...b, commentary: ev.commentary, commentarySource: ev.source } : b))
      );
    },

    onChat: (msg) => {
      setChatMessages((prev) => {
        if (prev.some((m) => m.id === msg.id)) return prev;
        return [...prev, msg].slice(-100);
      });
    },

    onLeaderboard: (lb) => setLeaderboard(lb || []),

    onPredictionScored: (ev) => {
      refreshMatchExtras(matchId);
      showToast(`Over ${ev.over} scored (${ev.actualRuns} runs)! Leaderboard updated.`);
    },

    onInningsSummary: (data) => {
      if (!data) return;
      setSummaries((prev) => {
        const filtered = prev.filter((s) => !(s.cycle === data.cycle && s.innings === data.innings));
        return [...filtered, data].sort((a, b) => a.innings - b.innings);
      });
      showToast(`AI Innings ${data.innings} summary ready!`);
    },

    onCycleReset: (ev) => {
      setScorecard(ev.scorecard);
      setSummaries([]);
      refreshMatchExtras(matchId);
    }
  });

  function handleAuthSuccess(token, nextUser) {
    storeAuth(token, nextUser);
    setUser(nextUser);
    showToast(`Welcome, ${nextUser.name}!`);
  }

  function handleLogout() {
    storeAuth('', null);
    setUser(null);
    showToast('Signed out.');
  }

  const connLabel =
    section === 'centre' && viewMode === 'real' && worldData?.liveConnected
      ? `World Live · ${lastPollSec}s`
      : socket.status === 'live'
      ? socket.lastLatencyMs !== null
        ? `WS Live · ${socket.lastLatencyMs}ms`
        : 'WS Live'
      : socket.status === 'replaying'
      ? 'Syncing...'
      : socket.status === 'reconnecting'
      ? `Reconnecting (${socket.reconnectAttempt})`
      : socket.status === 'offline'
      ? 'Offline'
      : 'Connecting...';

  const navItems = [
    { id: 'centre', label: 'Match Centre', short: 'Live', icon: Activity, badge: worldData?.matches?.length || null },
    { id: 'predict', label: 'Predictions', short: 'Predict', icon: Target, badge: leaderboard.length || null },
    { id: 'chat', label: 'Fan Lounge', short: 'Chat', icon: MessageSquare, badge: chatMessages.length || null },
    { id: 'ask', label: 'Ask AI', short: 'Ask AI', icon: Sparkles, badge: null },
    { id: 'scorecard', label: 'Scorecard', short: 'Stats', icon: BarChart3, badge: null },
    { id: 'hub', label: 'Live Hub', short: 'Hub', icon: Gauge, badge: user?.role === 'admin' ? 'ADM' : null }
  ];

  return (
    <div className="app-shell">
      <a href="#main-content" className="skip-link">
        Skip to live content
      </a>

      {/* =============================================================
          MULTI-NAVIGATION BAR CHROME (Bars 1, 2, and 3)
          ============================================================= */}
      <div className="sticky-chrome">
        {/* NAV BAR 1: Primary Broadcast Topbar */}
        <header className="nav-primary">
          <div className="nav-primary-inner">
            <button
              type="button"
              className="brand"
              onClick={() => setSection('centre')}
              aria-label="Go to Krikbuzz Live Match Centre"
            >
              <span className="brand-mark" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none">
                  <circle cx="12" cy="12" r="9" fill="#dc2626" />
                  <path d="M6.5 7.5 C10 10.5, 13.5 13.5, 17.5 16.5" stroke="#fef3c7" strokeWidth="1.9" strokeDasharray="2 2" strokeLinecap="round" />
                </svg>
              </span>
              <span className="brand-text-wrap">
                <span className="brand-name">
                  krikbuzz
                  <span className="brand-live-dot">LIVE</span>
                </span>
                <span className="brand-tagline">Realtime Match Centre</span>
              </span>
            </button>

            <div className="nav-primary-actions">
              <span
                className={`conn-pill ${(section === 'centre' && viewMode === 'real' && worldData?.liveConnected) || socket.status === 'live' ? 'live' : socket.status}`}
                role="status"
                aria-live="polite"
              >
                <span className="conn-dot" aria-hidden="true" />
                {connLabel}
              </span>

              <button
                type="button"
                className="icon-btn"
                onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
                aria-label={theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'}
                title={theme === 'light' ? 'Stadium Midnight (Dark)' : 'Studio Daylight (Light)'}
              >
                {theme === 'light' ? <Moon size={15} /> : <Sun size={15} />}
              </button>

              {pushAlerts.supported && (
                <button
                  type="button"
                  className={`icon-btn ${pushAlerts.enabled ? 'active' : ''}`}
                  onClick={async () => {
                    const on = await pushAlerts.toggle();
                    showToast(on ? 'Wicket alerts enabled!' : 'Wicket alerts muted');
                  }}
                  aria-label={pushAlerts.enabled ? 'Disable wicket alerts' : 'Enable wicket alerts'}
                  title="Wicket Alerts"
                >
                  {pushAlerts.enabled ? <Bell size={15} /> : <BellOff size={15} />}
                </button>
              )}

              {user ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span className="user-chip">
                    <User size={14} aria-hidden="true" />
                    <span style={{ maxWidth: 96, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {user.name}
                    </span>
                    <span className={`role-tag ${user.role === 'admin' ? '' : 'fan'}`}>{user.role}</span>
                  </span>
                  <button type="button" className="icon-btn" onClick={handleLogout} aria-label="Sign out" title="Sign out">
                    <LogOut size={15} />
                  </button>
                </div>
              ) : (
                <button type="button" className="auth-btn" onClick={() => setAuthModalOpen(true)}>
                  <User size={14} aria-hidden="true" />
                  Sign In
                </button>
              )}
            </div>
          </div>
        </header>

        {/* NAV BAR 2: Secondary Section Navigation Bar (Desktop/Tablet) */}
        <nav className="nav-secondary" aria-label="Primary sections">
          <div className="nav-secondary-inner">
            <div className="nav-tabs" role="tablist">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = section === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className={`nav-tab ${active ? 'active' : ''}`}
                    onClick={() => setSection(item.id)}
                  >
                    <Icon size={15} aria-hidden="true" />
                    <span>{item.label}</span>
                    {item.badge ? <span className="nav-badge tabular">{item.badge}</span> : null}
                  </button>
                );
              })}
            </div>

            <div className="nav-mode-toggle" role="group" aria-label="Data source mode">
              <button
                type="button"
                className={`mode-pill ${viewMode === 'real' ? 'active' : ''}`}
                onClick={() => {
                  setViewMode('real');
                  setSection('centre');
                }}
              >
                <Globe size={12} /> World Live
              </button>
              <button
                type="button"
                className={`mode-pill ${viewMode === 'sim' ? 'active' : ''}`}
                onClick={() => {
                  setViewMode('sim');
                  setSection('centre');
                }}
              >
                <Activity size={12} /> Demo Sim
              </button>
            </div>
          </div>
        </nav>

        {/* NAV BAR 3: Live World Scores Ribbon */}
        <WorldMatchesBar
          data={worldData}
          loading={worldLoading}
          selectedRealId={selectedRealId}
          mode={viewMode}
          onSelectRealMatch={(id) => {
            setSelectedRealId(id);
            setViewMode('real');
            setSection('centre');
          }}
          onRefresh={() => {
            fetchWorldMatches(true);
            if (selectedRealId) fetchRealMatchDetail(selectedRealId, true);
          }}
        />
      </div>

      {/* =============================================================
          MAIN CONTENT AREA
          ============================================================= */}
      <main id="main-content" className="main-container">
        {/* Mobile Data-Source Toggle */}
        {section === 'centre' && (
          <div className="mobile-mode-row">
            <div className="nav-mode-toggle" style={{ width: '100%' }}>
              <button
                type="button"
                style={{ flex: 1, justifyContent: 'center' }}
                className={`mode-pill ${viewMode === 'real' ? 'active' : ''}`}
                onClick={() => setViewMode('real')}
              >
                <Globe size={12} /> World Live
              </button>
              <button
                type="button"
                style={{ flex: 1, justifyContent: 'center' }}
                className={`mode-pill ${viewMode === 'sim' ? 'active' : ''}`}
                onClick={() => setViewMode('sim')}
              >
                <Activity size={12} /> Demo Sim
              </button>
            </div>
          </div>
        )}

        {offlineFallback && (
          <div className="banner warn" role="status">
            <WifiOff size={15} />
            <span>Offline mode: displaying cached scorecard snapshot. Will reconnect automatically.</span>
          </div>
        )}

        {/* ---------- SECTION 1: MATCH CENTRE ---------- */}
        {section === 'centre' && (
          viewMode === 'real' ? (
            <RealMatchView
              detail={realDetail}
              loading={realDetailLoading}
              error={realDetailError}
              lastPollSec={lastPollSec}
              onRefresh={() => fetchRealMatchDetail(selectedRealId, true)}
            />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              {matches.length > 0 && (
                <div className="match-strip" aria-label="Interactive simulation matches">
                  {matches.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      className={`match-pill ${m.id === matchId ? 'selected' : ''}`}
                      onClick={() => setMatchId(m.id)}
                    >
                      <span className={`live-chip ${m.status === 'completed' ? 'completed' : 'sim'}`}>
                        <span className="dot" />
                        {m.status === 'completed' ? 'FINAL' : 'DEMO SIM'}
                      </span>
                      <span className="match-pill-meta">
                        <span className="match-pill-title">{m.teamAShort} vs {m.teamBShort} · {m.format}</span>
                        <span className="match-pill-score tabular">{m.score}</span>
                      </span>
                    </button>
                  ))}
                </div>
              )}

              <ScorecardHeader scorecard={scorecard} lastSeq={scorecard?.lastSeq || 0} />

              <div className="split-grid-2">
                <section className="panel">
                  <div className="panel-header">
                    <h3 className="panel-title">
                      <Activity size={16} color="var(--emerald)" />
                      Ball-by-Ball Live Feed
                    </h3>
                    <span className="source-badge tabular">Seq #{scorecard?.lastSeq || 0}</span>
                  </div>
                  <LiveFeed balls={balls} loading={loading} error={loadError} />
                </section>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                  <PredictionsPanel
                    matchId={matchId}
                    user={user}
                    predictionData={predictionData}
                    leaderboard={leaderboard}
                    onPredictionSubmitted={() => refreshMatchExtras(matchId)}
                    onRequireAuth={() => setAuthModalOpen(true)}
                  />
                </div>
              </div>
            </div>
          )
        )}

        {/* ---------- SECTION 2: PREDICTIONS & LEADERBOARD ---------- */}
        {section === 'predict' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div className="section-header">
              <div>
                <h2 className="section-heading">
                  <Trophy size={22} color="var(--amber)" />
                  Over Predictions & Leaderboard
                </h2>
                <p className="section-sub">
                  Predict next over runs (0–5, 6–10, 11+). Locked automatically when the over begins. 10 pts exact · 3 pts adjacent.
                </p>
              </div>
              <span className="source-badge">Match: {matchId}</span>
            </div>

            <ScorecardHeader scorecard={scorecard} lastSeq={scorecard?.lastSeq || 0} />

            <div className="split-grid-equal">
              <PredictionsPanel
                matchId={matchId}
                user={user}
                predictionData={predictionData}
                leaderboard={leaderboard}
                onPredictionSubmitted={() => refreshMatchExtras(matchId)}
                onRequireAuth={() => setAuthModalOpen(true)}
              />
              <section className="panel">
                <div className="panel-header">
                  <h3 className="panel-title">
                    <Activity size={16} color="var(--emerald)" />
                    Live Over Progression
                  </h3>
                  <span className="source-badge">Syncs via WS</span>
                </div>
                <LiveFeed balls={balls.slice(-18)} loading={loading} error={loadError} />
              </section>
            </div>
          </div>
        )}

        {/* ---------- SECTION 3: FAN LOUNGE (CHAT) ---------- */}
        {section === 'chat' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div className="section-header">
              <div>
                <h2 className="section-heading">
                  <MessageSquare size={22} color="var(--emerald)" />
                  Fan Lounge
                </h2>
                <p className="section-sub">
                  Realtime match chat protected by a sliding-window rate limiter (5 msgs / 10s → HTTP 429) and AI moderation (HTTP 422).
                </p>
              </div>
              <span className="source-badge">{chatMessages.length} messages</span>
            </div>

            <div className="split-grid-2">
              <section className="panel">
                <div className="panel-header">
                  <h3 className="panel-title">
                    <MessageSquare size={16} color="var(--emerald)" />
                    Live Chat Stream
                  </h3>
                  <span className="live-chip"><span className="dot" /> REALTIME</span>
                </div>
                <ChatPanel
                  matchId={matchId}
                  user={user}
                  messages={chatMessages}
                  onMessageSent={(msg) =>
                    setChatMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]))
                  }
                  onRequireAuth={() => setAuthModalOpen(true)}
                />
              </section>

              <PredictionsPanel
                matchId={matchId}
                user={user}
                predictionData={predictionData}
                leaderboard={leaderboard}
                onPredictionSubmitted={() => refreshMatchExtras(matchId)}
                onRequireAuth={() => setAuthModalOpen(true)}
              />
            </div>
          </div>
        )}

        {/* ---------- SECTION 4: ASK AI ---------- */}
        {section === 'ask' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div className="section-header">
              <div>
                <h2 className="section-heading">
                  <Sparkles size={22} color="var(--purple)" />
                  Ask the Match AI
                </h2>
                <p className="section-sub">
                  Strictly grounded answers verified against live match data. Zero invented stats. Voice input supported.
                </p>
              </div>
              <div className="subtabs" style={{ minWidth: 260 }}>
                <button
                  type="button"
                  className={`subtab ${askSource === 'sim' ? 'active' : ''}`}
                  onClick={() => setAskSource('sim')}
                >
                  Demo Sim ({matchId})
                </button>
                <button
                  type="button"
                  className={`subtab ${askSource === 'real' ? 'active' : ''}`}
                  disabled={!selectedRealId}
                  onClick={() => setAskSource('real')}
                >
                  World Live
                </button>
              </div>
            </div>

            {askSource === 'real' && realDetail ? (
              <RealMatchView
                detail={realDetail}
                loading={realDetailLoading}
                error={realDetailError}
                lastPollSec={lastPollSec}
                onRefresh={() => fetchRealMatchDetail(selectedRealId, true)}
              />
            ) : (
              <div className="split-grid-2">
                <section className="panel">
                  <div className="panel-header">
                    <h3 className="panel-title">
                      <Sparkles size={16} color="var(--purple)" />
                      Grounded Q&A Assistant
                    </h3>
                    <span className="source-badge">Numeric Verifier Active</span>
                  </div>
                  <AskMatchPanel matchId={matchId} />
                </section>
                <ScorecardHeader scorecard={scorecard} lastSeq={scorecard?.lastSeq || 0} />
              </div>
            )}
          </div>
        )}

        {/* ---------- SECTION 5: SCORECARD & ANALYTICS ---------- */}
        {section === 'scorecard' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div className="section-header">
              <div>
                <h2 className="section-heading">
                  <BarChart3 size={22} color="var(--emerald)" />
                  Full Scorecard & Analytics
                </h2>
                <p className="section-sub">
                  Batting & bowling tables, Extras, Fall of Wickets, Over-by-Over Manhattan Chart, and AI Innings Summaries (G2).
                </p>
              </div>
            </div>

            <ScorecardHeader scorecard={scorecard} lastSeq={scorecard?.lastSeq || 0} />

            <section className="panel">
              <div className="panel-header">
                <h3 className="panel-title">
                  <BarChart3 size={16} color="var(--emerald)" />
                  Match Scorecard ({matchId})
                </h3>
                <span className="source-badge tabular">Cycle #{scorecard?.cycle || 1}</span>
              </div>
              <StatsPanel scorecard={scorecard} summaries={summaries} />
            </section>
          </div>
        )}

        {/* ---------- SECTION 6: LIVE HUB (TELEMETRY, ADMIN, BONUS) ---------- */}
        {section === 'hub' && (
          <LiveHubPanel
            matchId={matchId}
            user={user}
            socket={socket}
            pushAlerts={pushAlerts}
            onAction={() => refreshScorecardDetail(matchId)}
            onRequireAuth={() => setAuthModalOpen(true)}
          />
        )}
      </main>

      {/* NAV BAR 4: Mobile Bottom Dock */}
      <nav className="bottom-nav" aria-label="Mobile navigation">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              className={`bottom-tab ${section === item.id ? 'active' : ''}`}
              onClick={() => setSection(item.id)}
            >
              <Icon size={18} aria-hidden="true" />
              <span>{item.short}</span>
            </button>
          );
        })}
      </nav>

      <AuthModal open={authModalOpen} onClose={() => setAuthModalOpen(false)} onAuthSuccess={handleAuthSuccess} />

      {toast && (
        <div className="toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </div>
  );
}
