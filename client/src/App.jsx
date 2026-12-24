import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  Bell,
  BellOff,
  LogOut,
  MessageSquare,
  Moon,
  Shield,
  Sparkles,
  Sun,
  Target,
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
import AdminPanel from './components/AdminPanel.jsx';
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

  // Mode: 'real' (default: real live world match) | 'sim' (interactive demo match w/ predictions & chat)
  const [viewMode, setViewMode] = useState('real');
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

  const [mobileTab, setMobileTab] = useState('live');
  const [leftTab, setLeftTab] = useState('feed');
  const [rightTab, setRightTab] = useState('ask');

  const [toast, setToast] = useState(null);
  const pushAlerts = usePushAlerts();

  const showToast = useCallback((message, duration = 3500) => {
    setToast(message);
    window.clearTimeout(window.__kbToastTimer);
    window.__kbToastTimer = window.setTimeout(() => setToast(null), duration);
  }, []);

  // Live "updated Xs ago" counter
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
      } else if (!data.liveConnected) {
        // Fallback seamlessly to sim mode ONLY if the live feed cannot be reached at all
        setViewMode((curr) => (curr === 'real' && !selectedRealId ? 'sim' : curr));
      }
    } catch {
      // keep existing state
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

  // Poll live list every 30s
  useEffect(() => {
    fetchWorldMatches(false);
    const t = setInterval(() => fetchWorldMatches(false), 30_000);
    return () => clearInterval(t);
  }, [fetchWorldMatches]);

  // Poll selected REAL live match every 8s
  useEffect(() => {
    if (viewMode !== 'real' || !selectedRealId) return undefined;
    fetchRealMatchDetail(selectedRealId, false);
    const t = setInterval(() => fetchRealMatchDetail(selectedRealId, false), 8_000);
    return () => clearInterval(t);
  }, [viewMode, selectedRealId, fetchRealMatchDetail]);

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
      // ignore transient errors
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

  const refreshScorecardDetail = useCallback(
    (targetId) => {
      apiRequest(`/api/matches/${targetId}`)
        .then((res) => {
          setScorecard(res.scorecard);
          setSummaries(res.summaries || []);
        })
        .catch(() => {});
    },
    []
  );

  const socket = useMatchSocket(matchId, initialSince, {
    onBall: (ball) => {
      setBalls((prev) => {
        if (prev.some((b) => b.seq === ball.seq)) return prev;
        return [...prev, ball].sort((a, b) => a.seq - b.seq).slice(-200);
      });

      if (ball.scorecard) {
        setScorecard((prev) => ({ ...(prev || {}), ...ball.scorecard, lastSeq: ball.seq }));
      }

      if (viewMode === 'sim') {
        if (ball.isWicket) {
          showToast(`WICKET! ${ball.dismissedBatter || ball.batter} out · ${ball.scoreRuns}/${ball.scoreWickets}`);
          if (!ball.replayed) pushAlerts.notifyWicket(ball);
          refreshScorecardDetail(matchId);
        } else if (!ball.replayed && (ball.runsBatter === 6 || ball.runsBatter === 4)) {
          showToast(ball.runsBatter === 6 ? `SIX! ${ball.batter}` : `FOUR! ${ball.batter}`, 2200);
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
      if (viewMode === 'sim') showToast(`Over ${ev.over} scored (${ev.actualRuns} runs)!`);
    },

    onInningsSummary: (data) => {
      if (!data) return;
      setSummaries((prev) => {
        const filtered = prev.filter((s) => !(s.cycle === data.cycle && s.innings === data.innings));
        return [...filtered, data].sort((a, b) => a.innings - b.innings);
      });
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
    viewMode === 'real'
      ? worldData?.liveConnected
        ? `Real Live · ${lastPollSec}s`
        : 'Connecting...'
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

  return (
    <div className="app-shell">
      <a href="#main-content" className="skip-link">
        Skip to live scoreboard
      </a>

      {/* Signature Cricket Emerald Broadcast Header */}
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <span className="brand-mark" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none">
                <circle cx="12" cy="12" r="9" fill="#dc2626" />
                <path d="M6.5 7.5 C10 10.5, 13.5 13.5, 17.5 16.5" stroke="#fef3c7" strokeWidth="1.9" strokeDasharray="2 2" strokeLinecap="round" />
              </svg>
            </span>
            <span>krikbuzz</span>
            <span className="brand-badge">LIVE</span>
          </div>

          <div className="topbar-actions">
            <span className={`conn-pill ${viewMode === 'real' && worldData?.liveConnected ? 'live' : socket.status}`} role="status" aria-live="polite">
              <span className="conn-dot" aria-hidden="true" />
              {connLabel}
            </span>

            <button
              type="button"
              className="icon-btn"
              onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
              aria-label={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
              title={theme === 'light' ? 'Floodlight Dark Mode' : 'Daylight Broadcast Mode'}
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
                aria-label={pushAlerts.enabled ? 'Mute wicket alerts' : 'Enable wicket alerts'}
                title="Wicket Push Alerts"
              >
                {pushAlerts.enabled ? <Bell size={15} /> : <BellOff size={15} />}
              </button>
            )}

            {user ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span className="user-chip">
                  <User size={14} aria-hidden="true" />
                  <span style={{ maxWidth: 92, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {user.name}
                  </span>
                  {user.role === 'admin' && <span className="role-tag">Admin</span>}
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

      <main id="main-content" className="main-container">
        {/* Real-World Live Cricket Ticker (All 23+ live matches from ESPNcricinfo!) */}
        <WorldMatchesBar
          data={worldData}
          loading={worldLoading}
          selectedRealId={selectedRealId}
          mode={viewMode}
          onSelectRealMatch={(id) => {
            setSelectedRealId(id);
            setViewMode('real');
          }}
          onSelectDemoSim={() => setViewMode('sim')}
          onRefresh={() => {
            fetchWorldMatches(true);
            if (viewMode === 'real' && selectedRealId) fetchRealMatchDetail(selectedRealId, true);
          }}
        />

        {offlineFallback && (
          <div className="banner warn" role="status">
            <WifiOff size={15} />
            <span>Offline mode: displaying cached scorecard snapshot.</span>
          </div>
        )}

        {/* VIEW 1 (DEFAULT): REAL WORLD LIVE MATCH */}
        {viewMode === 'real' ? (
          <RealMatchView
            detail={realDetail}
            loading={realDetailLoading}
            error={realDetailError}
            lastPollSec={lastPollSec}
            onRefresh={() => fetchRealMatchDetail(selectedRealId, true)}
          />
        ) : (
          /* VIEW 2: INTERACTIVE PREDICTIONS / CHAT / ADMIN DEMO SIMULATOR */
          <>
            {matches.length > 0 && (
              <nav className="match-strip" aria-label="Interactive simulation matches">
                {matches.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    className={`match-pill ${m.id === matchId ? 'selected' : ''}`}
                    onClick={() => {
                      setMatchId(m.id);
                      setMobileTab('live');
                    }}
                    aria-pressed={m.id === matchId}
                  >
                    <span className={`live-chip ${m.status === 'completed' ? 'completed' : ''}`}>
                      <span className="dot" aria-hidden="true" />
                      {m.status === 'completed' ? 'FT' : 'SIM LIVE'}
                    </span>
                    <span className="match-pill-meta">
                      <span className="match-pill-title">
                        {m.teamAShort} vs {m.teamBShort} · {m.format}
                      </span>
                      <span className="match-pill-score tabular">{m.score}</span>
                    </span>
                  </button>
                ))}
              </nav>
            )}

            <ScorecardHeader scorecard={scorecard} lastSeq={scorecard?.lastSeq || 0} />

            <div className="workspace-grid">
              <section
                className={mobileTab === 'live' || mobileTab === 'stats' || mobileTab === 'admin' ? '' : 'mobile-hidden'}
                aria-label="Match commentary and scorecard"
              >
                <div className="panel">
                  <div className="subtabs" role="tablist">
                    <button
                      type="button"
                      role="tab"
                      className={`subtab ${(mobileTab === 'live' || leftTab === 'feed') && mobileTab !== 'stats' && mobileTab !== 'admin' ? 'active' : ''}`}
                      onClick={() => {
                        setLeftTab('feed');
                        setMobileTab('live');
                      }}
                    >
                      <Activity size={14} /> Ball-by-Ball
                    </button>
                    <button
                      type="button"
                      role="tab"
                      className={`subtab ${leftTab === 'stats' || mobileTab === 'stats' ? 'active' : ''}`}
                      onClick={() => {
                        setLeftTab('stats');
                        setMobileTab('stats');
                      }}
                    >
                      <BarChart3 size={14} /> Scorecard
                    </button>
                    {user?.role === 'admin' && (
                      <button
                        type="button"
                        role="tab"
                        className={`subtab ${leftTab === 'admin' || mobileTab === 'admin' ? 'active' : ''}`}
                        onClick={() => {
                          setLeftTab('admin');
                          setMobileTab('admin');
                        }}
                      >
                        <Shield size={14} /> Admin
                      </button>
                    )}
                  </div>

                  {mobileTab === 'stats' || (mobileTab !== 'live' && mobileTab !== 'admin' && leftTab === 'stats') ? (
                    <StatsPanel scorecard={scorecard} summaries={summaries} />
                  ) : mobileTab === 'admin' || (mobileTab !== 'live' && leftTab === 'admin') ? (
                    <AdminPanel matchId={matchId} user={user} onAction={() => refreshScorecardDetail(matchId)} />
                  ) : (
                    <LiveFeed balls={balls} loading={loading} error={loadError} />
                  )}
                </div>
              </section>

              <section className={mobileTab === 'predict' ? '' : 'mobile-hidden'} aria-label="Over predictions and leaderboard">
                <PredictionsPanel
                  matchId={matchId}
                  user={user}
                  predictionData={predictionData}
                  leaderboard={leaderboard}
                  onPredictionSubmitted={() => refreshMatchExtras(matchId)}
                  onRequireAuth={() => setAuthModalOpen(true)}
                />
              </section>

              <section className={mobileTab === 'chat' || mobileTab === 'ask' ? '' : 'mobile-hidden'} aria-label="AI assistant and fan chat">
                <div className="panel">
                  <div className="subtabs" role="tablist">
                    <button
                      type="button"
                      role="tab"
                      className={`subtab ${(rightTab === 'ask' && mobileTab !== 'chat') || mobileTab === 'ask' ? 'active' : ''}`}
                      onClick={() => {
                        setRightTab('ask');
                        setMobileTab('ask');
                      }}
                    >
                      <Sparkles size={14} /> Ask the Match
                    </button>
                    <button
                      type="button"
                      role="tab"
                      className={`subtab ${(rightTab === 'chat' && mobileTab !== 'ask') || mobileTab === 'chat' ? 'active' : ''}`}
                      onClick={() => {
                        setRightTab('chat');
                        setMobileTab('chat');
                      }}
                    >
                      <MessageSquare size={14} /> Fan Chat ({chatMessages.length})
                    </button>
                  </div>

                  {mobileTab === 'chat' || (mobileTab !== 'ask' && rightTab === 'chat') ? (
                    <ChatPanel
                      matchId={matchId}
                      user={user}
                      messages={chatMessages}
                      onMessageSent={(msg) =>
                        setChatMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]))
                      }
                      onRequireAuth={() => setAuthModalOpen(true)}
                    />
                  ) : (
                    <AskMatchPanel matchId={matchId} />
                  )}
                </div>
              </section>
            </div>
          </>
        )}
      </main>

      {viewMode === 'sim' && (
        <nav className="bottom-nav" aria-label="Mobile navigation">
          <button type="button" className={`bottom-tab ${mobileTab === 'live' ? 'active' : ''}`} onClick={() => { setMobileTab('live'); setLeftTab('feed'); }}>
            <Activity size={18} />
            <span>Live</span>
          </button>
          <button type="button" className={`bottom-tab ${mobileTab === 'predict' ? 'active' : ''}`} onClick={() => setMobileTab('predict')}>
            <Target size={18} />
            <span>Predict</span>
          </button>
          <button type="button" className={`bottom-tab ${mobileTab === 'chat' ? 'active' : ''}`} onClick={() => { setMobileTab('chat'); setRightTab('chat'); }}>
            <MessageSquare size={18} />
            <span>Chat</span>
          </button>
          <button type="button" className={`bottom-tab ${mobileTab === 'ask' ? 'active' : ''}`} onClick={() => { setMobileTab('ask'); setRightTab('ask'); }}>
            <Sparkles size={18} />
            <span>Ask AI</span>
          </button>
          <button type="button" className={`bottom-tab ${mobileTab === 'stats' ? 'active' : ''}`} onClick={() => { setMobileTab('stats'); setLeftTab('stats'); }}>
            <BarChart3 size={18} />
            <span>Stats</span>
          </button>
        </nav>
      )}

      <AuthModal open={authModalOpen} onClose={() => setAuthModalOpen(false)} onAuthSuccess={handleAuthSuccess} />

      {toast && (
        <div className="toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </div>
  );
}
