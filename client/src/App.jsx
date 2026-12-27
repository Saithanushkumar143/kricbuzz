import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BarChart3,
  Bell,
  BellOff,
  Compass,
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
import {
  apiRequest,
  cacheMatchSnapshot,
  cacheWorldMatches,
  getCachedMatchSnapshot,
  getCachedWorldMatches,
  getOrCreateSessionId,
  getStoredToken,
  getStoredUser,
  storeAuth
} from './api.js';
import { useMatchSocket } from './useMatchSocket.js';
import { usePushAlerts } from './usePushAlerts.js';
import MatchesDirectoryView from './components/MatchesDirectoryView.jsx';
import SeriesView from './components/SeriesView.jsx';
import ForYouView from './components/ForYouView.jsx';
import ProfileView from './components/ProfileView.jsx';
import LiveMatchCrexView from './components/LiveMatchCrexView.jsx';
import ChatPanel from './components/ChatPanel.jsx';
import AskMatchPanel from './components/AskMatchPanel.jsx';
import LiveHubPanel from './components/LiveHubPanel.jsx';
import AuthModal from './components/AuthModal.jsx';
import InAppAlertBanner from './components/InAppAlertBanner.jsx';
import { detectImportantSegment, parseOversToBalls } from './matchAlerts.js';
import {
  applyMatchViewToState,
  createEmptyViewerState,
  getViewerStorageKey,
  loadViewerState,
  saveViewerState
} from './viewerPreferences.js';

const THEME_KEY = 'krikbuzz_crex_theme';
const MAX_CHAT_MESSAGES = 200;
const HUB_ROOM_ID = 'hub';
const MAX_HUB_MESSAGES = 500;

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

  // Bottom dock: 'for_you' | 'matches' | 'series' | 'hub' | 'profile'
  // Inner views: 'live' | 'ask'
  const [section, setSection] = useState('for_you');
  const [dirTab, setDirTab] = useState('for_you');
  const [liveSubTab, setLiveSubTab] = useState('live');
  const [searchQuery, setSearchQuery] = useState('');
  const [discussOpen, setDiscussOpen] = useState(false);

  // Real world live data (pre-hydrated from cached session snapshot before Vercel connects)
  const [sessionId] = useState(() => getOrCreateSessionId());
  const [worldData, setWorldData] = useState(() => {
    const cached = getCachedWorldMatches()?.payload;
    return cached?.matches?.length ? { ...cached, fromSessionCache: true } : null;
  });
  const [worldLoading, setWorldLoading] = useState(() => !getCachedWorldMatches()?.payload?.matches?.length);
  const [selectedRealId, setSelectedRealId] = useState('');
  const selectedRealIdRef = useRef('');
  selectedRealIdRef.current = selectedRealId;
  const [realDetail, setRealDetail] = useState(null);
  const [realLoading, setRealLoading] = useState(false);
  const [realError, setRealError] = useState('');
  const [lastPollMs, setLastPollMs] = useState(Date.now());
  const [lastPollSec, setLastPollSec] = useState(0);

  // Separate live discussion room per match (keeps only latest 200 comments per match)
  const chatRoomId = selectedRealId ? `real:${selectedRealId}` : 'demo';
  const activeChatRoomRef = useRef(chatRoomId);
  activeChatRoomRef.current = chatRoomId;
  const [chatMessages, setChatMessages] = useState([]);
  const [incomingReaction, setIncomingReaction] = useState(null);

  const appendChatMessage = useCallback((msg) => {
    if (!msg) return;
    setChatMessages((prev) => {
      if (prev.some((m) => m.id === msg.id)) return prev;
      return [...prev, msg].slice(-MAX_CHAT_MESSAGES);
    });
  }, []);

  // Isolated Live Hub room (keeps latest 500 comments, separate from match Discuss drawers)
  const [hubMessages, setHubMessages] = useState([]);
  const [hubIncomingReaction, setHubIncomingReaction] = useState(null);

  const appendHubMessage = useCallback((msg) => {
    if (!msg) return;
    setHubMessages((prev) => {
      if (prev.some((m) => m.id === msg.id)) return prev;
      return [...prev, msg].slice(-MAX_HUB_MESSAGES);
    });
  }, []);

  const [user, setUser] = useState(() => getStoredUser());
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const profileMenuRef = useRef(null);
  const [toast, setToast] = useState(null);
  const [inAppAlerts, setInAppAlerts] = useState([]);
  const alertTimersRef = useRef(new Map());
  const matchSnapshotsRef = useRef(new Map());
  const seenAlertKeysRef = useRef(new Map());
  const recordedDetailViewRef = useRef('');
  const pushAlerts = usePushAlerts();

  const dismissInAppAlert = useCallback((id) => {
    const timer = alertTimersRef.current.get(id);
    if (timer) {
      window.clearTimeout(timer);
      alertTimersRef.current.delete(id);
    }
    setInAppAlerts((prev) => prev.filter((a) => a.id !== id));
  }, []);

  const pushInAppAlert = useCallback(
    (alert) => {
      if (!alert?.id) return;
      setInAppAlerts((prev) => {
        const next = [alert, ...prev.filter((a) => a.key !== alert.key)];
        const overflow = next.slice(2);
        for (const old of overflow) {
          const t = alertTimersRef.current.get(old.id);
          if (t) {
            window.clearTimeout(t);
            alertTimersRef.current.delete(old.id);
          }
        }
        return next.slice(0, 2);
      });
      const timer = window.setTimeout(() => {
        alertTimersRef.current.delete(alert.id);
        setInAppAlerts((prev) => prev.filter((a) => a.id !== alert.id));
      }, 5500);
      alertTimersRef.current.set(alert.id, timer);
    },
    []
  );

  useEffect(() => {
    const timers = alertTimersRef.current;
    return () => {
      for (const timer of timers.values()) {
        window.clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  const processMatchSnapshotForAlerts = useCallback(
    (next) => {
      const matchId = String(next?.matchId || next?.id || '').trim();
      if (!matchId) return;
      const prev = matchSnapshotsRef.current.get(matchId) || null;
      // Never overwrite full live snapshot with limited RSS summary
      if (prev && !prev.limitedDetails && next.limitedDetails) return;
      // Ignore stale / backward snapshots so old runs never re-trigger alerts
      if (
        prev?.activeInnings &&
        next?.activeInnings &&
        Number(prev.activeInnings.inningsNumber || 1) === Number(next.activeInnings.inningsNumber || 1)
      ) {
        const prevBalls = parseOversToBalls(prev.activeInnings.overs);
        const nextBalls = parseOversToBalls(next.activeInnings.overs);
        if ((prevBalls > 0 && nextBalls > 0 && nextBalls < prevBalls) || Number(next.activeInnings.runs ?? 0) < Number(prev.activeInnings.runs ?? 0)) {
          return;
        }
      }
      matchSnapshotsRef.current.set(matchId, next);
      if (!prev) return;

      const alert = detectImportantSegment(prev, next);
      if (!alert) return;
      let seenSet = seenAlertKeysRef.current.get(matchId);
      if (!seenSet) {
        seenSet = new Set();
        seenAlertKeysRef.current.set(matchId, seenSet);
      }
      if (seenSet.has(alert.key)) return;
      if (seenSet.size >= 120) {
        const oldest = seenSet.values().next().value;
        if (oldest) seenSet.delete(oldest);
      }
      seenSet.add(alert.key);

      pushInAppAlert(alert);

      if (alert.kind === 'wicket') {
        const s = next.activeInnings;
        pushAlerts.notifyWicket({
          seq: Date.now(),
          scoreRuns: s?.runs ?? 0,
          scoreWickets: s?.wickets ?? 0,
          oversDisplay: s?.overs || '',
          batter: s?.battingTeam || 'Wicket',
          description: alert.subtitle || next.status || 'Wicket fell!'
        });
      }
    },
    [pushInAppAlert, pushAlerts]
  );

  useEffect(() => {
    if (!profileMenuOpen) return undefined;
    const onPointerDown = (e) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(e.target)) {
        setProfileMenuOpen(false);
      }
    };
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setProfileMenuOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [profileMenuOpen]);

  const viewerStorageKey = getViewerStorageKey(user);
  const [viewerState, setViewerState] = useState(() => loadViewerState(getViewerStorageKey(getStoredUser())));

  useEffect(() => {
    setViewerState(loadViewerState(viewerStorageKey));
  }, [viewerStorageKey]);

  const updateViewerSettings = useCallback(
    (nextSettings) => {
      setViewerState((prev) => {
        const next = { ...(prev || createEmptyViewerState()), settings: nextSettings };
        saveViewerState(viewerStorageKey, next);
        return next;
      });
    },
    [viewerStorageKey]
  );

  const clearViewerHistory = useCallback(() => {
    setViewerState((prev) => {
      const next = {
        ...createEmptyViewerState(),
        settings: prev?.settings || createEmptyViewerState().settings
      };
      saveViewerState(viewerStorageKey, next);
      return next;
    });
    showToast('Watch history cleared');
  }, [viewerStorageKey]);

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
    setWorldLoading((curr) => (worldData?.matches?.length ? false : curr));
    try {
      const data = await apiRequest(`/api/world-matches${force ? '?refresh=true' : ''}`);
      setWorldData(data);
      if (Array.isArray(data.matches) && data.matches.length > 0) {
        cacheWorldMatches(data);
        setSelectedRealId((curr) => curr || data.matches[0].id);
      }
    } catch (err) {
      setWorldData((curr) => curr || { matches: [], liveConnected: false, error: `Could not load live feed (${err.message}).` });
    } finally {
      setWorldLoading(false);
    }
  }, [worldData?.matches?.length]);

  const fetchRealMatchDetail = useCallback(async (id, force = false, silent = false) => {
    if (!id) return;
    const cachedEntry = getCachedMatchSnapshot(id);
    const hasCachedMatch = Boolean(cachedEntry?.payload);
    if (!silent && hasCachedMatch) {
      setRealDetail((prev) => (prev && String(prev.matchId) === String(id) ? prev : { ...cachedEntry.payload, fromSessionCache: true }));
      setRealLoading(false);
    } else if (!silent) {
      setRealLoading(true);
    }
    setRealError('');
    try {
      const res = await apiRequest(`/api/world-matches/${encodeURIComponent(id)}${force ? '?refresh=true' : ''}`);
      if (selectedRealIdRef.current && String(selectedRealIdRef.current) !== String(id)) return;
      const next = res.match;
      if (next) {
        cacheMatchSnapshot(id, next);
        processMatchSnapshotForAlerts(next);
        setRealDetail((prev) => {
          if (prev && prev.matchId === next.matchId && !prev.limitedDetails && next.limitedDetails) {
            return prev;
          }
          if (
            prev &&
            prev.matchId === next.matchId &&
            !prev.fromSessionCache &&
            prev.status === next.status &&
            prev.activeInnings?.runs === next.activeInnings?.runs &&
            prev.activeInnings?.wickets === next.activeInnings?.wickets &&
            prev.activeInnings?.overs === next.activeInnings?.overs &&
            prev.commentary?.[0]?.id === next.commentary?.[0]?.id &&
            prev.limitedDetails === next.limitedDetails
          ) {
            return prev;
          }
          return next;
        });
      }
      setLastPollMs(Date.now());
      setLastPollSec(0);
    } catch (err) {
      if (!silent && !hasCachedMatch) setRealError(err.message || 'Unable to fetch live match');
    } finally {
      if (!silent) setRealLoading(false);
    }
  }, [processMatchSnapshotForAlerts]);

  useEffect(() => {
    fetchWorldMatches(false);
    const t = setInterval(() => fetchWorldMatches(false), 30_000);
    return () => clearInterval(t);
  }, [fetchWorldMatches]);

  // Low-latency WebSocket push for active real match + visibility-aware fallback poll
  useEffect(() => {
    if (!selectedRealId || section !== 'live') return undefined;
    fetchRealMatchDetail(selectedRealId, false, false);

    let ws = null;
    const customWs = (import.meta.env.VITE_WS_URL || '').replace(/\/$/, '');
    const customApi = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
    const isVercelStatic = typeof window !== 'undefined' && window.location.hostname.endsWith('.vercel.app') && !customWs;
    if (!isVercelStatic) {
      try {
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
              processMatchSnapshotForAlerts(msg.match);
              setRealDetail((prev) => {
                if (prev && prev.matchId === msg.match.matchId && !prev.limitedDetails && msg.match.limitedDetails) {
                  return prev;
                }
                return msg.match;
              });
              setLastPollMs(Date.now());
              setLastPollSec(0);
            }
          } catch { /* ignore */ }
        };
      } catch { /* fallback polling handles serverless */ }
    }

    const t = setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchRealMatchDetail(selectedRealId, false, true);
      }
    }, 4_000);

    return () => {
      clearInterval(t);
      if (ws) {
        ws.onclose = null;
        ws.close();
      }
    };
  }, [section, selectedRealId, fetchRealMatchDetail, processMatchSnapshotForAlerts]);

  // Identify the user's last viewed match from persisted history
  const lastViewedMatchId = String(viewerState?.recentMatches?.[0]?.id || '').trim();
  const lastViewedMeta = lastViewedMatchId
    ? (worldData?.matches || []).find((m) => String(m.id) === lastViewedMatchId)
    : null;
  const shouldWatchLastViewed =
    Boolean(lastViewedMatchId) &&
    section !== 'live' &&
    (!lastViewedMeta || lastViewedMeta.state !== 'result');

  // Ensure matches opened via direct URL hash (#match/<id>) are also saved as last viewed
  useEffect(() => {
    if (section !== 'live' || !realDetail?.matchId) {
      recordedDetailViewRef.current = '';
      return;
    }
    const id = String(realDetail.matchId);
    if (recordedDetailViewRef.current === id) return;
    recordedDetailViewRef.current = id;
    setViewerState((prev) => {
      const top = prev?.recentMatches?.[0];
      if (top && String(top.id) === id && Date.now() - Number(top.viewedAt || 0) < 10_000) {
        return prev;
      }
      const next = applyMatchViewToState(prev, {
        id,
        series: realDetail.seriesName || '',
        format: realDetail.format || '',
        title: realDetail.title || '',
        teamInfo: [realDetail.team1, realDetail.team2].filter(Boolean)
      });
      saveViewerState(viewerStorageKey, next);
      return next;
    });
  }, [section, realDetail, viewerStorageKey]);

  // Background watcher for the user's last viewed match (emits floating alerts for 4, 6, wicket, no-ball)
  useEffect(() => {
    if (!shouldWatchLastViewed) return undefined;
    let cancelled = false;

    const pollLastViewed = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const res = await apiRequest(`/api/world-matches/${encodeURIComponent(lastViewedMatchId)}`);
        if (!cancelled && res?.match) {
          processMatchSnapshotForAlerts(res.match);
        }
      } catch {
        /* ignore transient background fetch errors */
      }
    };

    pollLastViewed();

    let ws = null;
    const customWs = (import.meta.env.VITE_WS_URL || '').replace(/\/$/, '');
    const customApi = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
    const isVercelStatic = typeof window !== 'undefined' && window.location.hostname.endsWith('.vercel.app') && !customWs;
    if (!isVercelStatic) {
      try {
        const wsBase = customWs
          ? customWs
          : customApi
          ? customApi.replace(/^http/i, 'ws')
          : `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}`;
        ws = new WebSocket(`${wsBase}/ws?matchId=${encodeURIComponent(`real:${lastViewedMatchId}`)}`);
        ws.onmessage = (ev) => {
          try {
            const msg = JSON.parse(ev.data);
            if (!cancelled && (msg.type === 'real_match_snapshot' || msg.type === 'real_match_update') && msg.match) {
              processMatchSnapshotForAlerts(msg.match);
            }
          } catch { /* ignore */ }
        };
      } catch { /* polling handles fallback */ }
    }

    const t = setInterval(pollLastViewed, 6_000);
    return () => {
      cancelled = true;
      clearInterval(t);
      if (ws) {
        ws.onclose = null;
        ws.close();
      }
    };
  }, [shouldWatchLastViewed, lastViewedMatchId, processMatchSnapshotForAlerts]);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) return;
    apiRequest('/api/auth/me')
      .then((res) => { setUser(res.user); storeAuth(token, res.user); })
      .catch(() => { setUser(null); storeAuth('', null); });
  }, []);

  useEffect(() => {
    let cancelled = false;
    setChatMessages([]);
    setIncomingReaction(null);
    apiRequest(`/api/matches/${encodeURIComponent(chatRoomId)}/chat?limit=${MAX_CHAT_MESSAGES}`)
      .then((r) => {
        if (!cancelled) {
          setChatMessages((r.messages || []).slice(-MAX_CHAT_MESSAGES));
        }
      })
      .catch(() => {
        if (!cancelled) {
          setChatMessages([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [chatRoomId]);

  const socket = useMatchSocket(chatRoomId, 0, {
    onChat: (msg) => {
      if (msg?.matchId && msg.matchId !== activeChatRoomRef.current) return;
      appendChatMessage(msg);
    },
    onReaction: (ev) => {
      if (ev?.matchId && ev.matchId !== activeChatRoomRef.current) return;
      setIncomingReaction(ev);
    }
  });

  useEffect(() => {
    let cancelled = false;
    apiRequest(`/api/matches/${HUB_ROOM_ID}/chat?limit=${MAX_HUB_MESSAGES}`)
      .then((r) => {
        if (!cancelled) {
          setHubMessages((r.messages || []).slice(-MAX_HUB_MESSAGES));
        }
      })
      .catch(() => {
        if (!cancelled) setHubMessages([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const hubSocket = useMatchSocket(HUB_ROOM_ID, 0, {
    onChat: (msg) => {
      if (msg?.matchId && msg.matchId !== HUB_ROOM_ID) return;
      appendHubMessage(msg);
    },
    onReaction: (ev) => {
      if (ev?.matchId && ev.matchId !== HUB_ROOM_ID) return;
      setHubIncomingReaction(ev);
    }
  });

  const liveCount = (worldData?.matches || []).filter((m) => m.state === 'live').length;

  // Close Discuss drawer automatically whenever leaving an opened match
  useEffect(() => {
    if (section !== 'live' && discussOpen) {
      setDiscussOpen(false);
    }
  }, [section, discussOpen]);

  // Seed History API state so hardware/browser Back navigates inside the app instead of closing it
  useEffect(() => {
    const hash = window.location.hash || '';
    const matchFromHash = hash.match(/^#match\/([^/]+)/);
    if (matchFromHash) {
      const id = decodeURIComponent(matchFromHash[1]);
      setSelectedRealId(id);
      setLiveSubTab('live');
      setSection('live');
      window.history.replaceState({ kbView: 'matches', matchId: '' }, '', window.location.pathname + window.location.search);
      window.history.pushState({ kbView: 'live', matchId: id, tab: 'live' }, '', `#match/${encodeURIComponent(id)}`);
    } else if (!window.history.state?.kbView) {
      window.history.replaceState({ kbView: 'matches', matchId: '' }, '', window.location.pathname + window.location.search);
    }

    const onPopState = (ev) => {
      const st = ev.state;
      if (st?.kbView === 'discuss' && st.matchId) {
        setSelectedRealId(st.matchId);
        setSection('live');
        setDiscussOpen(true);
        return;
      }
      if (st?.kbView === 'live' && st.matchId) {
        setDiscussOpen(false);
        setSelectedRealId(st.matchId);
        if (st.tab) setLiveSubTab(st.tab);
        setSection('live');
        return;
      }
      // Default: return safely to Matches directory instead of exiting
      setDiscussOpen(false);
      setAuthModalOpen(false);
      setSection((curr) => (curr === 'live' || curr === 'ask' ? 'matches' : st?.kbView || 'matches'));
    };

    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  function openRealMatch(id) {
    const matchedItem = (worldData?.matches || []).find((m) => String(m.id) === String(id));
    if (matchedItem) {
      setViewerState((prev) => {
        const next = applyMatchViewToState(prev, matchedItem);
        saveViewerState(viewerStorageKey, next);
        return next;
      });
    }
    setDiscussOpen(false);
    setSelectedRealId(id);
    setLiveSubTab('live');
    setSection('live');
    if (window.history.state?.kbView !== 'live' || window.history.state?.matchId !== id) {
      window.history.pushState({ kbView: 'live', matchId: id, tab: 'live' }, '', `#match/${encodeURIComponent(id)}`);
    }
  }

  function goBackToMatches() {
    setDiscussOpen(false);
    if (window.history.state?.kbView === 'live' || window.history.state?.kbView === 'discuss') {
      window.history.back();
    } else {
      setSection('matches');
      window.history.replaceState({ kbView: 'matches', matchId: '' }, '', window.location.pathname + window.location.search);
    }
  }

  function openDiscussDrawer() {
    if (section !== 'live' || !selectedRealId) return;
    setDiscussOpen(true);
    if (window.history.state?.kbView !== 'discuss') {
      window.history.pushState(
        { kbView: 'discuss', matchId: selectedRealId, tab: liveSubTab },
        '',
        `#match/${encodeURIComponent(selectedRealId)}/discuss`
      );
    }
  }

  function closeDiscussDrawer() {
    if (window.history.state?.kbView === 'discuss') {
      window.history.back();
    } else {
      setDiscussOpen(false);
    }
  }

  function navigateSection(nextSection) {
    setDiscussOpen(false);
    setSection(nextSection);
    if (nextSection !== 'live') {
      window.history.replaceState({ kbView: nextSection, matchId: '' }, '', window.location.pathname + window.location.search);
    }
  }

  return (
    <div className="crex-shell">
      <a href="#main-content" className="skip-link">Skip to live scores</a>

      <div className="crex-sticky">
        <header className={`crex-topbar ${section === 'live' ? 'in-match' : ''}`}>
          <div className="crex-topbar-left">
            {section === 'live' ? (
              <>
                <button
                  type="button"
                  className="crex-icon-btn"
                  onClick={goBackToMatches}
                  aria-label="Back to matches"
                  title="Back to matches"
                >
                  <ArrowLeft size={16} aria-hidden="true" />
                </button>
                <span className="crex-match-header-title">
                  {realDetail?.team1?.short && realDetail?.team2?.short
                    ? `${realDetail.team1.short} vs ${realDetail.team2.short}${
                        realDetail.matchInfo?.matchLabel && realDetail.matchInfo.matchLabel.length <= 20
                          ? `, ${realDetail.matchInfo.matchLabel}`
                          : ''
                      }`
                    : 'Live match'}
                </span>
              </>
            ) : (
              <button type="button" className="crex-brand" onClick={() => navigateSection('matches')}>
                <span className="crex-logo-box" aria-hidden="true">
                  <img
                    src="/icon.svg"
                    alt=""
                    width="34"
                    height="34"
                    className="crex-logo-img"
                    decoding="async"
                  />
                </span>
                <span>Krikbuzz</span>
              </button>
            )}
          </div>

          <div className="crex-topbar-right">
            {(section === 'matches' || section === 'series' || section === 'for_you') && (
              <label className="crex-search-pill">
                <Search size={13} aria-hidden="true" />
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
              <div className="crex-profile-wrap" ref={profileMenuRef}>
                <button
                  type="button"
                  className={`crex-profile-trigger ${profileMenuOpen || section === 'profile' ? 'active' : ''}`}
                  onClick={() => setProfileMenuOpen((v) => !v)}
                  aria-expanded={profileMenuOpen}
                  aria-haspopup="menu"
                  aria-label="Profile menu"
                  title={`${user.name} (${user.email})`}
                >
                  {String(user.name || 'F')
                    .trim()
                    .split(/\s+/)
                    .slice(0, 2)
                    .map((w) => w[0])
                    .join('')
                    .toUpperCase() || 'F'}
                </button>

                {profileMenuOpen && (
                  <div className="crex-profile-menu" role="menu" aria-label="Profile menu">
                    <div className="crex-profile-menu-head">
                      <strong>{user.name}</strong>
                      <span>{user.email}</span>
                    </div>
                    <button
                      type="button"
                      role="menuitem"
                      className="crex-profile-menu-item"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        navigateSection('profile');
                      }}
                    >
                      <BarChart3 size={15} aria-hidden="true" />
                      <span>Profile &amp; Recommendations</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="crex-profile-menu-item"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        navigateSection('for_you');
                      }}
                    >
                      <Compass size={15} aria-hidden="true" />
                      <span>For You Feed</span>
                    </button>
                    <div className="crex-profile-menu-divider" />
                    <button
                      type="button"
                      role="menuitem"
                      className="crex-profile-menu-item danger"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        storeAuth('', null);
                        setUser(null);
                        showToast('Signed out');
                      }}
                    >
                      <LogOut size={15} aria-hidden="true" />
                      <span>Sign out</span>
                    </button>
                  </div>
                )}
              </div>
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
          <nav className="crex-subnav" aria-label="Match sections">
            {[
              { id: 'info', label: 'Match info' },
              { id: 'live', label: 'Live' },
              { id: 'scorecard', label: 'Scorecard' },
              { id: 'commentary', label: 'Commentary' },
              { id: 'graphs', label: 'Graphs' },
              { id: 'ask', label: 'Match Q&A' }
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                className={`crex-subtab sky-underline ${liveSubTab === t.id ? 'active' : ''}`}
                aria-current={liveSubTab === t.id ? 'page' : undefined}
                onClick={() => {
                  setLiveSubTab(t.id);
                  if (selectedRealId) {
                    window.history.replaceState(
                      { kbView: 'live', matchId: selectedRealId, tab: t.id },
                      '',
                      `#match/${encodeURIComponent(selectedRealId)}`
                    );
                  }
                }}
              >
                {t.label}
              </button>
            ))}
          </nav>
        )}
      </div>

      <main id="main-content" className={`crex-main ${section === 'live' ? 'in-match' : ''}`}>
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

        {section === 'for_you' && (
          <ForYouView
            worldData={worldData}
            viewerState={viewerState}
            searchQuery={searchQuery}
            pushAlerts={pushAlerts}
            onSelectRealMatch={openRealMatch}
            onOpenProfile={() => navigateSection('profile')}
            onOpenMatches={() => navigateSection('matches')}
          />
        )}

        {section === 'series' && (
          <SeriesView
            worldData={worldData}
            searchQuery={searchQuery}
            onSelectRealMatch={openRealMatch}
          />
        )}

        {section === 'profile' && (
          <ProfileView
            user={user}
            worldData={worldData}
            viewerState={viewerState}
            onUpdateSettings={updateViewerSettings}
            onClearHistory={clearViewerHistory}
            onOpenAuth={() => setAuthModalOpen(true)}
            onSignOut={() => {
              storeAuth('', null);
              setUser(null);
              showToast('Signed out');
            }}
            onOpenForYou={() => navigateSection('for_you')}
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
            matchId={HUB_ROOM_ID}
            maxMessages={MAX_HUB_MESSAGES}
            user={user}
            messages={hubMessages}
            onMessageSent={appendHubMessage}
            onRequireAuth={() => setAuthModalOpen(true)}
            socket={hubSocket}
            incomingReaction={hubIncomingReaction}
            pushAlerts={pushAlerts}
            onOpenAsk={() => setSection('ask')}
          />
        )}
      </main>

      {section === 'live' && selectedRealId && (
        <button type="button" className="discuss-fab" onClick={openDiscussDrawer} aria-label="Open fan chat discussion">
          <MessageSquare size={17} aria-hidden="true" />
          <span>Discuss</span>
        </button>
      )}

      {section === 'live' && discussOpen && (
        <div className="drawer-backdrop" onClick={closeDiscussDrawer}>
          <div className="drawer-sheet" role="dialog" aria-modal="true" aria-label="Fan Chat Discussion" onClick={(e) => e.stopPropagation()}>
            <div className="panel-header">
              <h3 className="panel-title">
                <MessageSquare size={16} color="var(--sky)" aria-hidden="true" />
                Fan Discuss ({chatMessages.length}/{MAX_CHAT_MESSAGES})
              </h3>
              <button type="button" className="crex-icon-btn" onClick={closeDiscussDrawer} aria-label="Close chat">
                <X size={16} aria-hidden="true" />
              </button>
            </div>
            <ChatPanel
              matchId={chatRoomId}
              user={user}
              messages={chatMessages}
              onMessageSent={appendChatMessage}
              onRequireAuth={() => setAuthModalOpen(true)}
            />
          </div>
        </div>
      )}

      {/* BOTTOM NAVIGATION BAR */}
      <nav className="crex-bottom-nav" aria-label="Main navigation">
        <div className="crex-bottom-inner">
          {[
            { id: 'matches', label: 'Matches', icon: Home, dot: liveCount > 0 },
            { id: 'for_you', label: 'For You', icon: Compass },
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
                onClick={() => navigateSection(item.id)}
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

      <InAppAlertBanner
        alerts={inAppAlerts}
        onOpenMatch={(matchId) => {
          setInAppAlerts([]);
          openRealMatch(matchId);
        }}
        onDismiss={dismissInAppAlert}
      />

      {toast && <div className="toast" role="status" aria-live="polite">{toast}</div>}
    </div>
  );
}
