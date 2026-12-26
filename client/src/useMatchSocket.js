import { useEffect, useRef, useState } from 'react';

export function useMatchSocket(matchId, initialSince, handlers) {
  const [status, setStatus] = useState('connecting');
  const [lastLatencyMs, setLastLatencyMs] = useState(null);
  const [replayedCount, setReplayedCount] = useState(0);
  const [reconnectAttempt, setReconnectAttempt] = useState(0);

  const lastSeqRef = useRef(initialSince || 0);
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    lastSeqRef.current = initialSince || 0;
  }, [matchId, initialSince]);

  useEffect(() => {
    if (!matchId) return undefined;

    let ws = null;
    let closedByUser = false;
    let retryTimer = null;
    let attempt = 0;

    function connect() {
      if (closedByUser) return;
      const since = lastSeqRef.current;
      const customWs = (import.meta.env.VITE_WS_URL || '').replace(/\/$/, '');
      const customApi = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
      let wsBase;
      if (customWs) {
        wsBase = customWs;
      } else if (customApi) {
        wsBase = customApi.replace(/^http/i, 'ws');
      } else {
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        wsBase = `${protocol}//${window.location.host}`;
      }
      const url = `${wsBase}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`;

      setStatus(attempt > 0 ? 'reconnecting' : 'connecting');

      try {
        ws = new WebSocket(url);
      } catch {
        scheduleReconnect();
        return;
      }

      ws.onopen = () => {
        attempt = 0;
        setReconnectAttempt(0);
        setStatus('replaying');
      };

      ws.onmessage = (event) => {
        let msg;
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }

        const h = handlersRef.current;

        switch (msg.type) {
          case 'replay_complete':
            if (typeof msg.lastSeq === 'number' && msg.lastSeq > lastSeqRef.current) {
              lastSeqRef.current = msg.lastSeq;
            }
            if (msg.replayedCount > 0) {
              setReplayedCount(msg.replayedCount);
            }
            setStatus('live');
            break;

          case 'snapshot':
            if (typeof msg.lastSeq === 'number' && msg.lastSeq > lastSeqRef.current) {
              lastSeqRef.current = msg.lastSeq;
            }
            setStatus('live');
            h?.onSnapshot?.(msg);
            break;

          case 'real_match_snapshot':
          case 'real_match_update':
            setStatus('live');
            break;

          case 'ball':
            if (typeof msg.seq === 'number') {
              if (msg.seq <= lastSeqRef.current) return; // deduplicate
              lastSeqRef.current = msg.seq;
            }
            if (!msg.replayed && typeof msg.emittedAt === 'number') {
              const latency = Math.max(0, Date.now() - msg.emittedAt);
              setLastLatencyMs(latency);
            }
            h?.onBall?.(msg);
            break;

          case 'commentary':
            h?.onCommentary?.(msg);
            break;

          case 'chat':
            h?.onChat?.(msg.message);
            break;

          case 'reaction':
            h?.onReaction?.(msg);
            break;

          case 'leaderboard':
            h?.onLeaderboard?.(msg.leaderboard);
            break;

          case 'prediction_scored':
            h?.onPredictionScored?.(msg);
            break;

          case 'innings_summary':
            h?.onInningsSummary?.(msg.data);
            break;

          case 'cycle_reset':
            if (typeof msg.lastSeq === 'number' && msg.lastSeq > lastSeqRef.current) {
              lastSeqRef.current = msg.lastSeq;
            }
            h?.onCycleReset?.(msg);
            break;

          default:
            break;
        }
      };

      ws.onclose = (ev) => {
        if (closedByUser) return;
        if (ev?.code === 1008) {
          setStatus('offline');
          return;
        }
        setStatus(navigator.onLine ? 'reconnecting' : 'offline');
        scheduleReconnect();
      };

      ws.onerror = () => {
        // onclose will trigger reconnection
      };
    }

    function scheduleReconnect() {
      if (closedByUser) return;
      attempt += 1;
      setReconnectAttempt(attempt);
      const delay = Math.min(8000, 600 * Math.pow(1.6, Math.min(attempt, 6)));
      retryTimer = setTimeout(connect, delay);
    }

    const handleOnline = () => {
      if (!ws || ws.readyState === WebSocket.CLOSED) {
        clearTimeout(retryTimer);
        connect();
      }
    };
    const handleOffline = () => setStatus('offline');

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    connect();

    return () => {
      closedByUser = true;
      clearTimeout(retryTimer);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (ws) {
        ws.onclose = null;
        ws.close();
      }
    };
  }, [matchId]);

  return { status, lastLatencyMs, replayedCount, reconnectAttempt, lastSeqRef };
}
