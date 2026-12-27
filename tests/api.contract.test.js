import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { startServer } from '../server/index.js';
import { config } from '../server/config.js';

let srv;
let baseUrl;
let wsBase;

async function jsonReq(path, { method = 'GET', body, token } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const data = await res.json();
  return { status: res.status, data };
}

before(async () => {
  srv = await startServer({ port: 0, dbPath: ':memory:', simAutostart: false, redisUrl: '' });
  baseUrl = `http://127.0.0.1:${srv.port}`;
  wsBase = `ws://127.0.0.1:${srv.port}`;

  // Ephemeral in-memory test fixture only (production DB has zero static/demo matches)
  const testRosterA = [
    { name: 'Batter One', role: 'bat', isBowler: false },
    { name: 'Batter Two', role: 'bat', isBowler: false },
    { name: 'Allrounder One', role: 'ar', isBowler: true }
  ];
  const testRosterB = [
    { name: 'Bowler One', role: 'bowl', isBowler: true },
    { name: 'Bowler Two', role: 'bowl', isBowler: true }
  ];
  srv.db.upsertMatch({
    id: 'test-match-1',
    title: 'Alpha vs Beta · Test',
    team_a: 'Alpha XI',
    team_a_short: 'ALP',
    team_b: 'Beta XI',
    team_b_short: 'BET',
    venue: 'Test Ground',
    format: 'T10',
    overs_limit: 10,
    status: 'live',
    cycle: 1,
    batting_first: 'ALP',
    batting_second: 'BET',
    team_a_roster: testRosterA,
    team_b_roster: testRosterB
  });
  for (let seq = 1; seq <= 4; seq += 1) {
    srv.db.insertBall({
      match_id: 'test-match-1',
      cycle: 1,
      seq,
      innings: 1,
      over_num: 1,
      ball_in_over: seq,
      legal_ball_num: seq,
      is_legal: 1,
      batter: 'Batter One',
      non_striker: 'Batter Two',
      bowler: 'Bowler One',
      runs_batter: seq === 1 ? 4 : 1,
      runs_extras: 0,
      runs_total: seq === 1 ? 4 : 1,
      extra_type: null,
      is_wicket: 0,
      wicket_type: null,
      dismissed_batter: null,
      fielder: null,
      score_runs: 3 + seq,
      score_wickets: 0,
      overs_display: `0.${seq}`,
      run_rate: 8.0,
      description: `Ball ${seq}`,
      commentary: `Ball ${seq} commentary`,
      commentary_source: 'grounded',
      created_at: new Date().toISOString()
    });
  }
});

after(async () => {
  await srv.stop();
});

describe('Required API & WebSocket contract', () => {
  let fanToken;
  let fan2Token;
  let adminToken;

  it('GET /api/health returns { status: "ok" }', async () => {
    const res = await jsonReq('/api/health');
    assert.equal(res.status, 200);
    assert.equal(res.data.status, 'ok');
  });

  it('GET /api/world-matches returns real world matches payload', async () => {
    const res = await jsonReq('/api/world-matches');
    assert.equal(res.status, 200);
    assert.ok(Array.isArray(res.data.matches));
    assert.ok(res.data.source);
  });

  it('POST /api/auth/signup and login work with bearer tokens and ignore forged role', async () => {
    const signup = await jsonReq('/api/auth/signup', {
      method: 'POST',
      body: { email: 'fan1@test.com', password: 'password123', name: 'Fan One', role: 'admin' }
    });
    assert.equal(signup.status, 201);
    assert.ok(signup.data.token);
    assert.equal(signup.data.user.role, 'fan'); // Must NEVER allow privilege escalation
    fanToken = signup.data.token;

    const dup = await jsonReq('/api/auth/signup', {
      method: 'POST',
      body: { email: 'fan1@test.com', password: 'password123', name: 'Fan Dup' }
    });
    assert.equal(dup.status, 409);

    const signup2 = await jsonReq('/api/auth/signup', {
      method: 'POST',
      body: { email: 'fan2@test.com', password: 'password123', name: 'Fan Two' }
    });
    assert.equal(signup2.status, 201);
    fan2Token = signup2.data.token;

    const badLogin = await jsonReq('/api/auth/login', {
      method: 'POST',
      body: { email: 'fan1@test.com', password: 'wrong' }
    });
    assert.equal(badLogin.status, 401);

    const adminLogin = await jsonReq('/api/auth/login', {
      method: 'POST',
      body: { email: config.adminEmail, password: config.adminPassword }
    });
    assert.equal(adminLogin.status, 200);
    assert.equal(adminLogin.data.user.role, 'admin');
    adminToken = adminLogin.data.token;
  });

  it('POST /api/matches/:id/simulate enforces admin role and reports simulator disabled', async () => {
    const unauth = await jsonReq('/api/matches/test-match-1/simulate', { method: 'POST', body: {} });
    assert.equal(unauth.status, 401);

    const asFan = await jsonReq('/api/matches/test-match-1/simulate', { method: 'POST', body: {}, token: fanToken });
    assert.equal(asFan.status, 403);

    const asAdmin = await jsonReq('/api/matches/test-match-1/simulate', {
      method: 'POST',
      body: { event: '4' },
      token: adminToken
    });
    assert.equal(asAdmin.status, 410);
  });

  it('GET /api/matches and /balls?since=<seq> return strictly increasing balls', async () => {
    const matchesRes = await jsonReq('/api/matches');
    assert.equal(matchesRes.status, 200);
    assert.ok(matchesRes.data.matches.some((m) => m.id === 'test-match-1'));

    const allRes = await jsonReq('/api/matches/test-match-1/balls?since=0');
    assert.equal(allRes.status, 200);
    assert.ok(allRes.data.balls.length >= 4);

    const sinceSeq = allRes.data.balls[1].seq;
    const partialRes = await jsonReq(`/api/matches/test-match-1/balls?since=${sinceSeq}`);
    assert.equal(partialRes.status, 200);
    assert.ok(partialRes.data.balls.every((b) => b.seq > sinceSeq));
    for (let i = 1; i < partialRes.data.balls.length; i += 1) {
      assert.ok(partialRes.data.balls[i].seq > partialRes.data.balls[i - 1].seq);
    }
  });

  it('predictions enforce locking and no duplicate predictions', async () => {
    // Over 1 has already started (balls in over 1) -> must be locked (409)
    const locked = await jsonReq('/api/matches/test-match-1/predictions', {
      method: 'POST',
      body: { innings: 1, over: 1, bucket: '6-10' },
      token: fanToken
    });
    assert.equal(locked.status, 409);

    // Invalid bucket -> 400
    const badBucket = await jsonReq('/api/matches/test-match-1/predictions', {
      method: 'POST',
      body: { innings: 1, over: 2, bucket: '100+' },
      token: fanToken
    });
    assert.equal(badBucket.status, 400);

    // Fan 1 predicts 11+ for Over 2, Fan 2 predicts 6-10 for Over 2
    const p1 = await jsonReq('/api/matches/test-match-1/predictions', {
      method: 'POST',
      body: { innings: 1, over: 2, bucket: '11+' },
      token: fanToken
    });
    assert.equal(p1.status, 201);

    // Double prediction -> 409
    const dupP1 = await jsonReq('/api/matches/test-match-1/predictions', {
      method: 'POST',
      body: { innings: 1, over: 2, bucket: '0-5' },
      token: fanToken
    });
    assert.equal(dupP1.status, 409);

    const p2 = await jsonReq('/api/matches/test-match-1/predictions', {
      method: 'POST',
      body: { innings: 1, over: 2, bucket: '6-10' },
      token: fan2Token
    });
    assert.equal(p2.status, 201);

    const lb = await jsonReq('/api/matches/test-match-1/leaderboard');
    assert.equal(lb.status, 200);
    assert.ok(Array.isArray(lb.data.leaderboard));
  });

  it('chat enforces AI moderation (422) and rate limit (5 per 10s -> 429)', async () => {
    const abusive = await jsonReq('/api/matches/test-match-1/chat', {
      method: 'POST',
      body: { text: 'shut up you asshole idiot' },
      token: fanToken
    });
    assert.equal(abusive.status, 422);

    // Send 5 valid messages
    const fresh = await jsonReq('/api/auth/signup', {
      method: 'POST',
      body: { email: 'chatter@test.com', password: 'password123', name: 'Chatter' }
    });
    const chatToken = fresh.data.token;

    for (let i = 1; i <= 5; i += 1) {
      const ok = await jsonReq('/api/matches/test-match-1/chat', {
        method: 'POST',
        body: { text: `Go team! Cheer #${i}` },
        token: chatToken
      });
      assert.equal(ok.status, 201);
    }

    const limited = await jsonReq('/api/matches/test-match-1/chat', {
      method: 'POST',
      body: { text: 'Too fast message #6' },
      token: chatToken
    });
    assert.equal(limited.status, 429);
  });

  it('keeps discussions separate per match and prunes each room to latest 200 comments', async () => {
    const roomA = 'real:match-alpha';
    const roomB = 'real:match-beta';

    // Invalid unknown match IDs and malformed real: IDs must still return 404
    const missingRes = await jsonReq('/api/matches/nonexistent-match/chat');
    assert.equal(missingRes.status, 404);
    const badRealRes = await jsonReq(`/api/matches/${encodeURIComponent('real:bad/id space')}/chat`);
    assert.equal(badRealRes.status, 404);

    // Seed 205 comments into roomA and 3 comments into roomB
    for (let i = 1; i <= 205; i += 1) {
      srv.db.insertChatMessage({
        matchId: roomA,
        userId: 'u-alpha',
        userName: 'Alpha Fan',
        userRole: 'fan',
        text: `Alpha comment #${i}`
      });
    }
    for (let i = 1; i <= 3; i += 1) {
      srv.db.insertChatMessage({
        matchId: roomB,
        userId: 'u-beta',
        userName: 'Beta Fan',
        userRole: 'fan',
        text: `Beta comment #${i}`
      });
    }

    // roomA must contain ONLY the latest 200 comments (#6 .. #205); #1 .. #5 deleted
    const resA = await jsonReq(`/api/matches/${encodeURIComponent(roomA)}/chat?limit=200`);
    assert.equal(resA.status, 200);
    assert.equal(resA.data.matchId, roomA);
    assert.equal(resA.data.maxMessages, 200);
    assert.equal(resA.data.messages.length, 200);
    assert.equal(resA.data.messages[0].text, 'Alpha comment #6');
    assert.equal(resA.data.messages[199].text, 'Alpha comment #205');

    // Confirm raw SQLite table pruned older rows for roomA
    const rawCountA = srv.db.sql
      .prepare('SELECT COUNT(*) AS cnt FROM chat_messages WHERE match_id = ?')
      .get(roomA);
    assert.equal(Number(rawCountA.cnt), 200);

    // roomB remains completely separate and intact
    const resB = await jsonReq(`/api/matches/${encodeURIComponent(roomB)}/chat?limit=200`);
    assert.equal(resB.status, 200);
    assert.equal(resB.data.messages.length, 3);
    assert.equal(resB.data.messages[0].text, 'Beta comment #1');
    assert.equal(resB.data.messages[2].text, 'Beta comment #3');
    assert.ok(resB.data.messages.every((m) => m.matchId === roomB));

    // Posting via API to roomA succeeds (201) and keeps count strictly at 200
    const postRes = await jsonReq(`/api/matches/${encodeURIComponent(roomA)}/chat`, {
      method: 'POST',
      body: { text: 'Alpha live API comment #206' },
      token: fanToken
    });
    assert.equal(postRes.status, 201);
    assert.equal(postRes.data.message.matchId, roomA);

    const afterA = await jsonReq(`/api/matches/${encodeURIComponent(roomA)}/chat?limit=200`);
    assert.equal(afterA.data.messages.length, 200);
    assert.equal(afterA.data.messages[0].text, 'Alpha comment #7');
    assert.equal(afterA.data.messages[199].text, 'Alpha live API comment #206');

    const rawAfterA = srv.db.sql
      .prepare('SELECT COUNT(*) AS cnt FROM chat_messages WHERE match_id = ?')
      .get(roomA);
    assert.equal(Number(rawAfterA.cnt), 200);
  });

  it('keeps the hub room isolated from matches and prunes it to latest 500 comments', async () => {
    for (let i = 1; i <= 505; i += 1) {
      srv.db.insertChatMessage({
        matchId: 'hub',
        userId: 'u-hub',
        userName: 'Hub Fan',
        userRole: 'fan',
        text: `Hub comment #${i}`
      });
    }

    const hubRes = await jsonReq('/api/matches/hub/chat?limit=500');
    assert.equal(hubRes.status, 200);
    assert.equal(hubRes.data.matchId, 'hub');
    assert.equal(hubRes.data.maxMessages, 500);
    assert.equal(hubRes.data.messages.length, 500);
    assert.equal(hubRes.data.messages[0].text, 'Hub comment #6');
    assert.equal(hubRes.data.messages[499].text, 'Hub comment #505');

    const rawHub = srv.db.sql
      .prepare('SELECT COUNT(*) AS cnt FROM chat_messages WHERE match_id = ?')
      .get('hub');
    assert.equal(Number(rawHub.cnt), 500);

    // Match room B remains completely untouched by hub messages
    const matchRes = await jsonReq('/api/matches/real%3Amatch-beta/chat?limit=200');
    assert.equal(matchRes.status, 200);
    assert.equal(matchRes.data.messages.length, 3);
    assert.ok(matchRes.data.messages.every((m) => m.matchId === 'real:match-beta'));

    // Posting via API keeps hub strictly capped at 500
    const postHub = await jsonReq('/api/matches/hub/chat', {
      method: 'POST',
      body: { text: 'Hub live API comment #506' },
      token: fanToken
    });
    assert.equal(postHub.status, 201);
    assert.equal(postHub.data.maxMessages, 500);
    assert.equal(postHub.data.message.matchId, 'hub');

    const afterHub = await jsonReq('/api/matches/hub/chat?limit=500');
    assert.equal(afterHub.data.messages.length, 500);
    assert.equal(afterHub.data.messages[0].text, 'Hub comment #7');
    assert.equal(afterHub.data.messages[499].text, 'Hub live API comment #506');

    // WebSocket /ws?matchId=hub must stay open, emit replay_complete, and deliver live hub chat
    const wsUrl = `${baseUrl.replace('http:', 'ws:')}/ws?matchId=hub&since=0`;
    const received = [];
    const ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Hub WS timeout')), 5000);
      ws.addEventListener('message', async (ev) => {
        const msg = JSON.parse(String(ev.data));
        received.push(msg);
        if (msg.type === 'replay_complete') {
          await jsonReq('/api/matches/hub/chat', {
            method: 'POST',
            body: { text: 'Hub WS live check #507' },
            token: fanToken
          });
        }
        if (msg.type === 'chat' && msg.message?.text === 'Hub WS live check #507') {
          clearTimeout(timer);
          resolve();
        }
      });
      ws.addEventListener('close', (ev) => {
        clearTimeout(timer);
        if (ev.code === 1008) reject(new Error('Hub WS unexpectedly closed with 1008'));
      });
      ws.addEventListener('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });
    ws.close();
    assert.ok(received.some((m) => m.type === 'replay_complete' && m.matchId === 'hub'));
    assert.ok(received.some((m) => m.type === 'chat' && m.message?.text === 'Hub WS live check #507'));
  });

  it('POST /api/matches/:id/ask returns grounded answers and refuses out-of-scope', async () => {
    const topRes = await jsonReq('/api/matches/test-match-1/ask', {
      method: 'POST',
      body: { question: 'Who is the top scorer?' }
    });
    assert.equal(topRes.status, 200);
    assert.equal(topRes.data.refused, false);
    assert.ok(topRes.data.answer.length > 10);

    const weatherRes = await jsonReq('/api/matches/test-match-1/ask', {
      method: 'POST',
      body: { question: 'What is the weather forecast tomorrow?' }
    });
    assert.equal(weatherRes.status, 200);
    assert.equal(weatherRes.data.refused, true);
  });

  it('enforces rate limiting (429) on Hub chat, match chat, and Match Q&A ask boxes', async () => {
    // 1. Hub chat rate limit (5 per 10s -> 6th returns 429)
    // Note: earlier hub test already posted 2 messages as fanToken; use a fresh user token for deterministic 5->429
    const rateUserRes = await jsonReq('/api/auth/signup', {
      method: 'POST',
      body: { email: 'ratelimit@test.local', password: 'Password123!', name: 'Rate Tester' }
    });
    assert.equal(rateUserRes.status, 201);
    const rateToken = rateUserRes.data.token;

    for (let i = 1; i <= 5; i += 1) {
      const r = await jsonReq('/api/matches/hub/chat', {
        method: 'POST',
        body: { text: `Hub rate msg ${i}` },
        token: rateToken
      });
      assert.equal(r.status, 201);
    }
    const hubLimited = await jsonReq('/api/matches/hub/chat', {
      method: 'POST',
      body: { text: 'Hub rate msg 6' },
      token: rateToken
    });
    assert.equal(hubLimited.status, 429);
    assert.equal(hubLimited.data.code, 'RATE_LIMITED');
    assert.ok(hubLimited.data.retryAfterSec >= 1);

    // 2. Match Q&A (/api/matches/test-match-1/ask) rate limit (5 per 10s -> 6th returns 429)
    for (let i = 1; i <= 5; i += 1) {
      const r = await jsonReq('/api/matches/test-match-1/ask', {
        method: 'POST',
        body: { question: `Who is top scorer? (${i})` },
        token: rateToken
      });
      assert.equal(r.status, 200);
    }
    const askLimited = await jsonReq('/api/matches/test-match-1/ask', {
      method: 'POST',
      body: { question: 'Who is top scorer? (6)' },
      token: rateToken
    });
    assert.equal(askLimited.status, 429);
    assert.equal(askLimited.data.code, 'RATE_LIMITED');
    assert.ok(askLimited.data.retryAfterSec >= 1);

    // 3. Real-match Q&A (/api/world-matches/:id/ask) rate limit (5 per 10s -> 6th returns 429)
    for (let i = 1; i <= 5; i += 1) {
      await jsonReq('/api/world-matches/999999/ask', {
        method: 'POST',
        body: { question: `What is the score? (${i})` },
        token: rateToken
      });
    }
    const worldAskLimited = await jsonReq('/api/world-matches/999999/ask', {
      method: 'POST',
      body: { question: 'What is the score? (6)' },
      token: rateToken
    });
    assert.equal(worldAskLimited.status, 429);
    assert.equal(worldAskLimited.data.code, 'RATE_LIMITED');
    assert.ok(worldAskLimited.data.retryAfterSec >= 1);
  });

  it('WebSocket /ws?matchId=test-match-1&since=<seq> replays missed balls before live ones', async () => {
    const beforeBalls = await jsonReq('/api/matches/test-match-1/balls?since=0');
    const replayFrom = beforeBalls.data.lastSeq - 3;

    const received = [];
    await new Promise((resolve, reject) => {
      const ws = new WebSocket(`${wsBase}/ws?matchId=test-match-1&since=${replayFrom}`);
      const timer = setTimeout(() => {
        ws.close();
        reject(new Error('WS replay timed out'));
      }, 4000);

      ws.on('message', async (raw) => {
        const msg = JSON.parse(String(raw));
        received.push(msg);

        if (msg.type === 'replay_complete') {
          const nextSeq = beforeBalls.data.lastSeq + 1;
          const liveBall = {
            seq: nextSeq,
            runsBatter: 6,
            description: 'Live six'
          };
          srv.wsHub.broadcast('test-match-1', { type: 'ball', seq: nextSeq, ball: liveBall });
        }

        if (msg.type === 'ball' && !msg.replayed) {
          clearTimeout(timer);
          ws.close();
          resolve();
        }
      });

      ws.on('error', reject);
    });

    const balls = received.filter((m) => m.type === 'ball');
    assert.ok(balls.length === 4, `Expected 3 replayed + 1 live ball, got ${balls.length}`);
    assert.equal(balls[0].seq, replayFrom + 1);
    assert.equal(balls[1].seq, replayFrom + 2);
    assert.equal(balls[2].seq, replayFrom + 3);
    assert.equal(balls[3].seq, replayFrom + 4);
    assert.equal(balls[3].replayed, undefined);
  });
});
