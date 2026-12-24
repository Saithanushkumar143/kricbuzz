import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { startServer } from '../server/index.js';
import { config } from '../server/config.js';

const CLIENT_COUNT = 50;
const BALL_COUNT = 5;
const MAX_LATENCY_MS = 1000;

async function run() {
  const srv = await startServer({ port: 0, dbPath: ':memory:', simAutostart: false, redisUrl: '' });
  const baseUrl = `http://127.0.0.1:${srv.port}`;
  const wsBase = `ws://127.0.0.1:${srv.port}`;

  try {
    // Login as admin to drive deterministic deliveries
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: config.adminEmail, password: config.adminPassword })
    });
    const { token: adminToken } = await loginRes.json();

    const initialRes = await fetch(`${baseUrl}/api/matches/demo/balls?since=0`);
    const initialData = await initialRes.json();
    const startSeq = initialData.lastSeq;

    // 1. Connect 50 simultaneous WebSocket clients
    const clients = [];
    const latencies = [];
    const receivedByClient = new Map();

    await Promise.all(
      Array.from({ length: CLIENT_COUNT }, (_, idx) =>
        new Promise((resolve, reject) => {
          const ws = new WebSocket(`${wsBase}/ws?matchId=demo&since=${startSeq}`);
          const list = [];
          receivedByClient.set(idx, list);

          ws.on('message', (raw) => {
            const msg = JSON.parse(String(raw));
            if (msg.type === 'replay_complete') {
              resolve();
            } else if (msg.type === 'ball') {
              const latency = typeof msg.emittedAt === 'number' ? Date.now() - msg.emittedAt : 0;
              latencies.push(latency);
              list.push(msg.seq);
            }
          });
          ws.on('error', reject);
          clients.push(ws);
        })
      )
    );

    console.log(`[load-test] Connected ${CLIENT_COUNT} WebSocket clients at seq=${startSeq}`);

    // 2. Emit 5 balls and verify every single client gets every single ball in order within 1000ms
    const expectedSeqs = [];
    for (let i = 0; i < BALL_COUNT; i += 1) {
      const res = await fetch(`${baseUrl}/api/matches/demo/simulate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify({ event: i % 2 === 0 ? '4' : '1' })
      });
      const data = await res.json();
      expectedSeqs.push(data.ball.seq);
      await new Promise((r) => setTimeout(r, 80));
    }

    // Wait briefly for final frames to drain
    await new Promise((r) => setTimeout(r, 300));

    for (let idx = 0; idx < CLIENT_COUNT; idx += 1) {
      const got = receivedByClient.get(idx);
      assert.deepEqual(got, expectedSeqs, `Client #${idx} missed or reordered balls: got=${got} expected=${expectedSeqs}`);
    }

    const maxLatency = Math.max(...latencies);
    const avgLatency = Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length);
    console.log(
      `[load-test] All ${CLIENT_COUNT} clients received ${BALL_COUNT}/${BALL_COUNT} balls in order! avg=${avgLatency}ms max=${maxLatency}ms`
    );
    assert.ok(maxLatency < MAX_LATENCY_MS, `Max fan-out latency ${maxLatency}ms exceeded ${MAX_LATENCY_MS}ms!`);

    // 3. Disconnect 10 clients, emit 4 balls while offline, reconnect with lastSeq and verify lossless replay
    const lastSeqBeforeDrop = expectedSeqs[expectedSeqs.length - 1];
    for (let i = 0; i < 10; i += 1) {
      clients[i].close();
    }
    await new Promise((r) => setTimeout(r, 100));

    const missedSeqs = [];
    for (let i = 0; i < 4; i += 1) {
      const res = await fetch(`${baseUrl}/api/matches/demo/simulate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify({ event: '2' })
      });
      const data = await res.json();
      missedSeqs.push(data.ball.seq);
    }

    await Promise.all(
      Array.from({ length: 10 }, (_, idx) =>
        new Promise((resolve, reject) => {
          const ws = new WebSocket(`${wsBase}/ws?matchId=demo&since=${lastSeqBeforeDrop}`);
          const replayed = [];
          ws.on('message', (raw) => {
            const msg = JSON.parse(String(raw));
            if (msg.type === 'ball') replayed.push(msg.seq);
            if (msg.type === 'replay_complete') {
              assert.deepEqual(replayed, missedSeqs, `Reconnected client #${idx} mismatch`);
              ws.close();
              resolve();
            }
          });
          ws.on('error', reject);
        })
      )
    );

    console.log(`[load-test] Reconnect replay PASS: 10 clients recovered ${missedSeqs.length} missed balls in exact order!`);

    for (let i = 10; i < CLIENT_COUNT; i += 1) {
      clients[i].close();
    }
  } finally {
    await srv.stop();
  }
}

run().catch((err) => {
  console.error('[load-test] FAILED:', err);
  process.exit(1);
});
