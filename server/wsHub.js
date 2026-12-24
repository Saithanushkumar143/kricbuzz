import { WebSocketServer, WebSocket } from 'ws';
import { computeScorecard } from './cricket.js';

export function createWsHub({ server, db, pubsub }) {
  const wss = new WebSocketServer({ server, path: '/ws', perMessageDeflate: false });
  // Map<matchId, Set<ClientState>>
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

  // Subscribe to pub/sub fan-out
  const unsubscribe = pubsub.subscribe((matchId, payload) => {
    const room = rooms.get(matchId);
    if (!room || room.size === 0) return;

    // Pre-serialize once per broadcast for fast O(N) fan-out to 50..10,000+ sockets
    const serialized = JSON.stringify(payload);
    const tagged = { ...payload, __serialized: serialized };

    for (const client of room) {
      if (client.ws.readyState !== WebSocket.OPEN) continue;
      deliverLiveEvent(client, tagged);
    }
  });

  wss.on('connection', (ws, req) => {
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

    const match = db.getMatch(matchId);
    if (!match) {
      safeSend(ws, JSON.stringify({ type: 'error', error: `Match '${matchId}' not found` }));
      ws.close(1008, 'Match not found');
      return;
    }

    const client = {
      ws,
      matchId,
      isAlive: true,
      replaying: true,
      buffer: [],
      lastSentSeq: sinceSeq ?? 0
    };

    getRoom(matchId).add(client);

    ws.on('pong', () => {
      client.isAlive = true;
    });

    ws.on('message', (data) => {
      try {
        const msg = JSON.parse(String(data));
        if (msg?.type === 'ping') {
          safeSend(ws, JSON.stringify({ type: 'pong', ts: Date.now() }));
        }
      } catch {
        // Ignore non-JSON frames
      }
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

    // --- Replay-Before-Live Protocol (M3) ---
    try {
      if (hasSince) {
        // Fetch every missed ball with seq > sinceSeq in ascending order
        let cursor = sinceSeq;
        let replayedCount = 0;
        const BATCH = 500;
        while (true) {
          const missed = db.getBallsSince(matchId, cursor, BATCH);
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
        // Fresh connection without since: send current scorecard snapshot & set cursor to current lastSeq
        const currentBalls = db.getCycleBalls(matchId, match.cycle);
        const scorecard = computeScorecard(match, currentBalls);
        client.lastSentSeq = scorecard.lastSeq;
        safeSend(
          ws,
          JSON.stringify({
            type: 'snapshot',
            matchId,
            lastSeq: scorecard.lastSeq,
            scorecard
          })
        );
      }

      // Flush any live events buffered during replay, strictly ordered and deduplicated by seq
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

  // Heartbeat every 25s to reap dead connections
  const heartbeat = setInterval(() => {
    for (const room of rooms.values()) {
      for (const client of room) {
        if (!client.isAlive) {
          client.ws.terminate();
          room.delete(client);
          continue;
        }
        client.isAlive = false;
        if (client.ws.readyState === WebSocket.OPEN) {
          client.ws.ping();
        }
      }
    }
  }, 25_000);
  heartbeat.unref?.();

  return {
    broadcast(matchId, event) {
      pubsub.publish(matchId, event);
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
          try {
            client.ws.close(1001, 'Server shutting down');
          } catch {
            // ignore
          }
        }
      }
      wss.close();
    }
  };
}
