import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  Bell,
  BellOff,
  LogOut,
  MessageSquare,
  Shield,
  Sparkles,
  Target,
  User,
  WifiOff
} from 'lucide-react';
import { apiRequest, cacheMatchSnapshot, getCachedMatchSnapshot, getStoredToken, getStoredUser, storeAuth } from './api.js';
import { useMatchSocket } from './useMatchSocket.js';
import { usePushAlerts } from './usePushAlerts.js';
import ScorecardHeader from './components/ScorecardHeader.jsx';
import LiveFeed from './components/LiveFeed.jsx';
import PredictionsPanel from './components/PredictionsPanel.jsx';
import ChatPanel from './components/ChatPanel.jsx';
import AskMatchPanel from './components/AskMatchPanel.jsx';
import StatsPanel from './components/StatsPanel.jsx';
import AdminPanel from './components/AdminPanel.jsx';
import AuthModal from './components/AuthModal.jsx';

export default function App() {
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

  // Navigation states
  const [mobileTab, setMobileTab] = useState('live');
  const [leftTab, setLeftTab] = useState('feed'); // desktop left: feed | stats | admin
  const [rightTab, setRightTab] = useState('ask'); // desktop right: ask | chat

  const [toast, setToast] = useState(null);
  const pushAlerts = usePushAlerts();

  const showToast = useCallback((message, duration = 3500) => {
    setToast(message);
    window.clearTimeout(window.__kbToastTimer);
    window.__kbToastTimer = window.setTimeout(() => setToast(null), duration);
  }, []);

  // Validate stored auth token once on mount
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
      // Offline PWA fallback to cached scorecard snapshot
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

  // Refresh predictions when user signs in/out
  useEffect(() => {
    refreshMatchExtras(matchId);
  }, [user, matchId, refreshMatchExtras]);

  // Refresh match pill scores periodically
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
          cacheMatchSnapshot(targetId, {
            scorecard: res.scorecard,
            balls: balls.slice(-60),
            summaries: res.summaries || [],
            leaderboard
          });
        })
        .catch(() => {});
    },
    [balls, leaderboard]
  );

  // Live WebSocket with guaranteed reconnect replay-before-live
  const socket = useMatchSocket(matchId, initialSince, {
    onBall: (ball) => {
      setBalls((prev) => {
        if (prev.some((b) => b.seq === ball.seq)) return prev;
        const next = [...prev, ball].sort((a, b) => a.seq - b.seq);
        return next.slice(-200);
      });

      if (ball.scorecard) {
        setScorecard((prev) => {
          const merged = {
            ...(prev || {}),
            ...ball.scorecard,
            lastSeq: ball.seq
          };
          return merged;
        });
      }

      // Periodically sync full batting/bowling tables on wickets or over boundaries or every live ball
      if (ball.isWicket) {
        showToast(`WICKET! ${ball.dismissedBatter || ball.batter} out · ${ball.scoreRuns}/${ball.scoreWickets}`);
        if (!ball.replayed) pushAlerts.notifyWicket(ball);
        refreshScorecardDetail(matchId);
      } else if (!ball.replayed && (ball.runsBatter === 6 || ball.runsBatter === 4)) {
        showToast(ball.runsBatter === 6 ? `SIX! ${ball.batter}` : `FOUR! ${ball.batter}`, 2200);
      }

      if (ball.isLegal && ball.legalBallNum % 6 === 0) {
        refreshMatchExtras(matchId);
      }
      // Keep stats table fresh
      if (!ball.replayed) {
        apiRequest(`/api/matches/${matchId}`)
          .then((res) => {
            setScorecard(res.scorecard);
            setSummaries(res.summaries || []);
            cacheMatchSnapshot(matchId, {
              scorecard: res.scorecard,
              balls: [],
              summaries: res.summaries || [],
              leaderboard
            });
          })
          .catch(() => {});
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

    onLeaderboard: (lb) => {
      setLeaderboard(lb || []);
    },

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
      showToast(`AI Innings ${data.innings} summary ready!`, 4000);
    },

    onCycleReset: (ev) => {
      setScorecard(ev.scorecard);
      setSummaries([]);
      refreshMatchExtras(matchId);
      showToast(`New match cycle #${ev.cycle} started!`, 3500);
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
    socket.status === 'live'
      ? socket.lastLatencyMs !== null
        ? `Live · ${socket.lastLatencyMs}ms`
        : 'Live'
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

      {/* Sticky Top Navbar */}
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <span className="brand-mark" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none">
                <circle cx="12" cy="12" r="9" fill="#fef2f2" fillOpacity="0.18" stroke="#fecaca" strokeWidth="1.5" />
                <path d="M6.5 7.5 C10 10.5, 13.5 13.5, 17.5 16.5" stroke="#fef3c7" strokeWidth="1.7" strokeDasharray="2 2" strokeLinecap="round" />
              </svg>
            </span>
            <span>Krikbuzz</span>
            <span className="brand-badge">LIVE</span>
          </div>

          <div className="topbar-actions">
            <span className={`conn-pill ${socket.status}`} role="status" aria-live="polite">
              <span className="conn-dot" aria-hidden="true" />
              {connLabel}
            </span>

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
                  <span style={{ maxWidth: 96, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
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
        {/* Match Selector Pills */}
        {matches.length > 0 && (
          <nav className="match-strip" aria-label="Matches">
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
                <span
                  className={`live-chip ${m.status === 'completed' ? 'completed' : ''}`}
                  style={{ fontSize: '0.58rem', padding: '2px 5px' }}
                >
                  <span className="dot" aria-hidden="true" />
                  {m.status === 'completed' ? 'FT' : 'LIVE'}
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

        {/* Offline PWA Fallback Banner */}
        {offlineFallback && (
          <div className="banner warn" role="status">
            <WifiOff size={15} />
            <span>Offline mode: displaying cached scorecard snapshot. Will auto-sync when back online.</span>
          </div>
        )}

        {/* Replayed balls notice */}
        {socket.replayedCount > 0 && socket.status === 'live' && (
          <div className="banner info" role="status" style={{ padding: '6px 12px', fontSize: '0.74rem' }}>
            Caught up! Replayed {socket.replayedCount} missed ball{socket.replayedCount === 1 ? '' : 's'} in order before resuming live feed.
          </div>
        )}

        {/* Sticky Broadcast Scoreboard */}
        <ScorecardHeader scorecard={scorecard} lastSeq={scorecard?.lastSeq || 0} />

        {/* 3-Column Desktop / Tabbed Mobile Workspace */}
        <div className="workspace-grid">
          {/* Column 1: Live Feed / Full Stats / Admin */}
          <section
            className={mobileTab === 'live' || mobileTab === 'stats' || mobileTab === 'admin' ? '' : 'mobile-hidden'}
            aria-label="Match commentary and scorecard"
          >
            <div className="panel">
              <div className="subtabs" role="tablist" aria-label="Feed views">
                <button
                  type="button"
                  role="tab"
                  aria-selected={leftTab === 'feed' || mobileTab === 'live'}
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
                  aria-selected={leftTab === 'stats' || mobileTab === 'stats'}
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
                    aria-selected={leftTab === 'admin' || mobileTab === 'admin'}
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
                <AdminPanel
                  matchId={matchId}
                  user={user}
                  onAction={() => refreshScorecardDetail(matchId)}
                />
              ) : (
                <LiveFeed balls={balls} loading={loading} error={loadError} />
              )}
            </div>
          </section>

          {/* Column 2: Predictions & Live Leaderboard */}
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

          {/* Column 3: Ask the Match AI & Fan Chat */}
          <section className={mobileTab === 'chat' || mobileTab === 'ask' ? '' : 'mobile-hidden'} aria-label="AI assistant and fan chat">
            <div className="panel">
              <div className="subtabs" role="tablist" aria-label="Community and AI">
                <button
                  type="button"
                  role="tab"
                  aria-selected={rightTab === 'ask' || mobileTab === 'ask'}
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
                  aria-selected={rightTab === 'chat' || mobileTab === 'chat'}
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
      </main>

      {/* Mobile Bottom Navigation */}
      <nav className="bottom-nav" aria-label="Mobile navigation">
        <button
          type="button"
          className={`bottom-tab ${mobileTab === 'live' ? 'active' : ''}`}
          onClick={() => {
            setMobileTab('live');
            setLeftTab('feed');
          }}
        >
          <Activity size={18} aria-hidden="true" />
          <span>Live</span>
        </button>
        <button
          type="button"
          className={`bottom-tab ${mobileTab === 'predict' ? 'active' : ''}`}
          onClick={() => setMobileTab('predict')}
        >
          <Target size={18} aria-hidden="true" />
          <span>Predict</span>
        </button>
        <button
          type="button"
          className={`bottom-tab ${mobileTab === 'chat' ? 'active' : ''}`}
          onClick={() => {
            setMobileTab('chat');
            setRightTab('chat');
          }}
        >
          <MessageSquare size={18} aria-hidden="true" />
          <span>Chat</span>
        </button>
        <button
          type="button"
          className={`bottom-tab ${mobileTab === 'ask' ? 'active' : ''}`}
          onClick={() => {
            setMobileTab('ask');
            setRightTab('ask');
          }}
        >
          <Sparkles size={18} aria-hidden="true" />
          <span>Ask AI</span>
        </button>
        <button
          type="button"
          className={`bottom-tab ${mobileTab === 'stats' ? 'active' : ''}`}
          onClick={() => {
            setMobileTab('stats');
            setLeftTab('stats');
          }}
        >
          <BarChart3 size={18} aria-hidden="true" />
          <span>Stats</span>
        </button>
      </nav>

      {/* Auth Modal */}
      <AuthModal open={authModalOpen} onClose={() => setAuthModalOpen(false)} onAuthSuccess={handleAuthSuccess} />

      {/* Live Toast */}
      {toast && (
        <div className="toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </div>
  );
}
