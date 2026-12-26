import { WebSocketServer, WebSocket } from 'ws';
import { computeScorecard } from './cricket.js';

export function createWsHub({ server, db, pubsub, worldMatchesService }) {
  const wss = new WebSocketServer({ server, path: '/ws', perMessageDeflate: false });
  const rooms = new Map();

  function getRoom(matchId) {
    if (!rooms.has(matchId)) rooms.set(matchId, new Set());
    return rooms.get(matchId);
  }

  function safeSend(ws, raw) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(raw);
    }
  }

  function deliverLiveEvent(client, event) {
    if (client.replaying) {
      client.buffer.push(event);
      return;
    }
    if (event.type === 'ball') {
      const seq = Number(event.seq);
      if (seq <= client.lastSentSeq) return;
      client.lastSentSeq = seq;
    }
    safeSend(client.ws, event.__serialized || JSON.stringify(event));
  }

  const unsubscribe = pubsub.subscribe((matchId, payload) => {
    const room = rooms.get(matchId);
    if (!room || room.size === 0) return;

    const serialized = JSON.stringify(payload);
    const tagged = { ...payload, __serialized: serialized };

    for (const client of room) {
      if (client.ws.readyState !== WebSocket.OPEN) continue;
      deliverLiveEvent(client, tagged);
    }
  });

  wss.on('connection', async (ws, req) => {
    let url;
    try {
      url = new URL(req.url || '/ws', 'http://localhost');
    } catch {
      ws.close(1008, 'Invalid URL');
      return;
    }

    const matchId = url.searchParams.get('matchId') || 'demo';
    const sinceParam = url.searchParams.get('since');
    const hasSince = sinceParam !== null && sinceParam !== '' && !Number.isNaN(Number(sinceParam));
    const sinceSeq = hasSince ? Math.max(0, Math.floor(Number(sinceParam))) : null;

    const client = {
      ws,
      matchId,
      isAlive: true,
      replaying: true,
      buffer: [],
      lastSentSeq: sinceSeq ?? 0
    };

    getRoom(matchId).add(client);

    ws.on('pong', () => { client.isAlive = true; });
    ws.on('message', (data) => {
      try {
        const msg = JSON.parse(String(data));
        if (msg?.type === 'ping') safeSend(ws, JSON.stringify({ type: 'pong', ts: Date.now() }));
      } catch { /* ignore */ }
    });
    ws.on('close', () => {
      const room = rooms.get(matchId);
      if (room) {
        room.delete(client);
        if (room.size === 0) rooms.delete(matchId);
      }
    });
    ws.on('error', () => {
      const room = rooms.get(matchId);
      if (room) room.delete(client);
    });

    try {
      // Isolated global Fan Hub watchparty room: /ws?matchId=hub
      if (matchId === 'hub') {
        client.replaying = false;
        safeSend(
          ws,
          JSON.stringify({
            type: 'replay_complete',
            matchId: 'hub',
            since: sinceSeq ?? 0,
            lastSeq: 0,
            replayedCount: 0
          })
        );
        return;
      }

      // Real-world live match push room: /ws?matchId=real:<cricinfoId>
      if (matchId.startsWith('real:')) {
        const realId = matchId.slice(5);
        client.replaying = false;
        safeSend(
          ws,
          JSON.stringify({
            type: 'replay_complete',
            matchId,
            since: sinceSeq ?? 0,
            lastSeq: 0,
            replayedCount: 0
          })
        );
        const cached = worldMatchesService?.getCachedDetail?.(realId) || null;
        if (cached) {
          safeSend(ws, JSON.stringify({ type: 'real_match_snapshot', matchId: realId, emittedAt: Date.now(), match: cached }));
        } else if (worldMatchesService) {
          worldMatchesService
            .getMatchDetail(realId)
            .then((detail) => {
              safeSend(ws, JSON.stringify({ type: 'real_match_snapshot', matchId: realId, emittedAt: Date.now(), match: detail }));
            })
            .catch(() => {});
        }
        return;
      }

      const match = await db.getMatch(matchId);
      if (!match) {
        safeSend(ws, JSON.stringify({ type: 'error', error: `Match '${matchId}' not found` }));
        ws.close(1008, 'Match not found');
        return;
      }

      if (hasSince) {
        let cursor = sinceSeq;
        let replayedCount = 0;
        const BATCH = 500;
        while (true) {
          const missed = await db.getBallsSince(matchId, cursor, BATCH);
          if (missed.length === 0) break;
          for (const ball of missed) {
            safeSend(ws, JSON.stringify({ type: 'ball', ...ball, replayed: true }));
            cursor = ball.seq;
            replayedCount += 1;
          }
          if (missed.length < BATCH) break;
        }
        client.lastSentSeq = cursor;
        safeSend(
          ws,
          JSON.stringify({
            type: 'replay_complete',
            matchId,
            since: sinceSeq,
            lastSeq: cursor,
            replayedCount
          })
        );
      } else {
        const currentBalls = await db.getCycleBalls(matchId, match.cycle);
        const scorecard = computeScorecard(match, currentBalls);
        client.lastSentSeq = scorecard.lastSeq;
        safeSend(ws, JSON.stringify({ type: 'snapshot', matchId, lastSeq: scorecard.lastSeq, scorecard }));
      }

      const bufferedBalls = client.buffer
        .filter((e) => e.type === 'ball')
        .sort((a, b) => Number(a.seq) - Number(b.seq));
      const bufferedOthers = client.buffer.filter((e) => e.type !== 'ball');
      client.buffer = [];
      client.replaying = false;

      for (const ev of bufferedBalls) {
        const seq = Number(ev.seq);
        if (seq > client.lastSentSeq) {
          client.lastSentSeq = seq;
          safeSend(ws, ev.__serialized || JSON.stringify(ev));
        }
      }
      for (const ev of bufferedOthers) {
        safeSend(ws, ev.__serialized || JSON.stringify(ev));
      }
    } catch (err) {
      client.replaying = false;
      console.error('[wsHub] Replay error:', err.message);
    }
  });

  const heartbeat = setInterval(() => {
    for (const room of rooms.values()) {
      for (const client of room) {
        if (!client.isAlive) {
          client.ws.terminate();
          room.delete(client);
          continue;
        }
        client.isAlive = false;
        if (client.ws.readyState === WebSocket.OPEN) client.ws.ping();
      }
    }
  }, 25_000);
  heartbeat.unref?.();

  return {
    broadcast(matchId, event) {
      pubsub.publish(matchId, event);
    },

    getWatchedRealIds() {
      const ids = [];
      for (const [mId, room] of rooms.entries()) {
        if (mId.startsWith('real:') && room.size > 0) {
          ids.push(mId.slice(5));
        }
      }
      return ids;
    },

    getStats() {
      let totalConnections = 0;
      const byMatch = {};
      for (const [mId, room] of rooms.entries()) {
        byMatch[mId] = room.size;
        totalConnections += room.size;
      }
      return { totalConnections, byMatch, pubsubMode: pubsub.getMode() };
    },

    close() {
      clearInterval(heartbeat);
      unsubscribe();
      for (const room of rooms.values()) {
        for (const client of room) {
          try { client.ws.close(1001, 'Server shutting down'); } catch { /* ignore */ }
        }
      }
      wss.close();
    }
  };
}
