import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import { config, ROOT_DIR } from './config.js';
import { hashPassword, makeAuthMiddleware, sanitizeUser, signToken, verifyPassword } from './auth.js';
import {
  buildMatchFacts,
  computeScorecard,
  isOverLocked,
  isValidBucket,
  PREDICTION_BUCKETS
} from './cricket.js';
import { SlidingWindowRateLimiter } from './rateLimit.js';
import { answerRealMatchQuestion, createWorldMatchesService } from './worldMatches.js';

async function formatMatchListItem(match, db) {
  const cycleBalls = await db.getCycleBalls(match.id, match.cycle);
  const scorecard = computeScorecard(match, cycleBalls);
  return {
    id: match.id,
    title: match.title,
    teamA: match.team_a,
    teamAShort: match.team_a_short,
    teamB: match.team_b,
    teamBShort: match.team_b_short,
    venue: match.venue,
    format: match.format,
    oversLimit: match.overs_limit,
    status: scorecard.phase === 'completed' ? 'completed' : match.status,
    phase: scorecard.phase,
    cycle: match.cycle,
    lastSeq: scorecard.lastSeq,
    resultText: scorecard.resultText,
    score: `${scorecard.activeInnings.battingShort} ${scorecard.activeInnings.runs}/${scorecard.activeInnings.wickets} (${scorecard.activeInnings.overs})`,
    activeInnings: scorecard.activeInnings,
    inningsSummary: scorecard.innings.map((i) => ({
      innings: i.innings,
      team: i.battingTeam,
      short: i.battingShort,
      runs: i.runs,
      wickets: i.wickets,
      overs: i.overs,
      completed: i.completed
    }))
  };
}

// Express 4 async error wrapper
const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export function createApp({ db, wsHub, simulator, ai, pubsub, worldMatchesService: injectedWorldService, livePoller }) {
  const app = express();
  const { optionalAuth, requireAuth, requireRole } = makeAuthMiddleware(db);
  const chatRateLimiter = new SlidingWindowRateLimiter(config.chatRateLimitMax, config.chatRateLimitWindowMs);
  const askRateLimiter = new SlidingWindowRateLimiter(config.chatRateLimitMax, config.chatRateLimitWindowMs);
  const reactionRateLimiter = new SlidingWindowRateLimiter(15, 5_000);
  const worldMatchesService = injectedWorldService || createWorldMatchesService({ ai, db });

  const pruneTimer = setInterval(() => {
    chatRateLimiter.prune();
    askRateLimiter.prune();
    reactionRateLimiter.prune();
  }, 60_000);
  pruneTimer.unref?.();

  app.use(cors());
  app.use(express.json({ limit: '256kb' }));

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // --- Health (Required contract) ---
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      db: db.kind || 'sqlite',
      instanceId: config.instanceId,
      pubsubMode: pubsub?.getMode?.() || 'memory',
      aiProvider: ai.getProviderName(),
      ws: wsHub?.getStats?.() || { totalConnections: 0 },
      simulator: simulator?.getStatus?.() || { running: false },
      livePipeline: livePoller?.getStatus?.() || { running: false, feedMetrics: worldMatchesService.getMetrics() }
    });
  });

  // --- Auth (Required contract + M1) ---
  app.post('/api/auth/signup', asyncHandler(async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const name = String(req.body?.name || '').trim();

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Valid email is required' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters' });
    }
    if (name.length < 2 || name.length > 60) {
      return res.status(400).json({ error: 'Name must be between 2 and 60 characters' });
    }
    if (await db.getUserByEmail(email)) {
      return res.status(409).json({ error: 'An account with this email already exists' });
    }

    const created = await db.createUser({
      email,
      name,
      passwordHash: hashPassword(password),
      role: 'fan'
    });
    const user = sanitizeUser(created);
    const token = signToken({ sub: user.id, email: user.email, role: user.role });

    return res.status(201).json({ token, user });
  }));

  app.post('/api/auth/login', asyncHandler(async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }
    const existing = await db.getUserByEmail(email);
    if (!existing || !verifyPassword(password, existing.password_hash)) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const user = sanitizeUser(existing);
    const token = signToken({ sub: user.id, email: user.email, role: user.role });
    return res.json({ token, user });
  }));

  app.get('/api/auth/me', requireAuth, (req, res) => {
    res.json({ user: req.user });
  });

  // --- Real-World Live Matches ---
  app.get('/api/world-matches', asyncHandler(async (req, res) => {
    const forceRefresh = req.query.refresh === 'true' || req.query.refresh === '1';
    res.json(await worldMatchesService.getWorldMatches({ forceRefresh }));
  }));

  app.get('/api/world-matches/:id', asyncHandler(async (req, res) => {
    try {
      const forceRefresh = req.query.refresh === 'true' || req.query.refresh === '1';
      const detail = await worldMatchesService.getMatchDetail(req.params.id, { forceRefresh });
      return res.json({ match: detail });
    } catch (err) {
      return res.status(502).json({ error: `Unable to fetch live match ${req.params.id}: ${err.message}` });
    }
  }));

  app.get('/api/world-matches/:id/stream', async (req, res) => {
    const id = req.params.id;
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    let closed = false;
    let lastFingerprint = '';
    const sendEvent = (eventName, payload) => {
      if (closed) return;
      res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
    };

    const tick = async () => {
      try {
        const detail = await worldMatchesService.getMatchDetail(id, { forceRefresh: false });
        const fp = `${detail.activeInnings?.runs}-${detail.activeInnings?.wickets}-${detail.activeInnings?.overs}-${detail.commentary?.[0]?.id || ''}-${detail.status}`;
        if (fp !== lastFingerprint) {
          lastFingerprint = fp;
          sendEvent('match_update', { matchId: id, emittedAt: Date.now(), match: detail });
        } else {
          res.write(': heartbeat\n\n');
        }
      } catch (err) {
        sendEvent('stream_error', { error: err.message });
      }
    };

    await tick();
    const timer = setInterval(tick, 2500);
    req.on('close', () => {
      closed = true;
      clearInterval(timer);
    });
  });

  app.post('/api/world-matches/:id/ask', optionalAuth, asyncHandler(async (req, res) => {
    const question = String(req.body?.question || '').trim();
    if (!question) return res.status(400).json({ error: 'question is required' });
    if (question.length > 400) return res.status(400).json({ error: 'question must be 400 characters or fewer' });
    const rateKey = `${req.user?.id || req.ip || 'anon'}:world:${req.params.id}`;
    const limitCheck = askRateLimiter.check(rateKey);
    if (!limitCheck.allowed) {
      res.setHeader('Retry-After', String(limitCheck.retryAfterSec));
      return res.status(429).json({
        error: `Rate limit exceeded: max ${config.chatRateLimitMax} questions per ${config.chatRateLimitWindowMs / 1000} seconds. Try again in ${limitCheck.retryAfterSec}s.`,
        code: 'RATE_LIMITED',
        retryAfterSec: limitCheck.retryAfterSec
      });
    }
    try {
      const detail = await worldMatchesService.getMatchDetail(req.params.id, { forceRefresh: false });
      const qaResult = await ai.askRealMatch(question, detail, answerRealMatchQuestion);
      return res.json({
        ...qaResult,
        feedSource: detail.source,
        updatedAt: detail.updatedAt
      });
    } catch (err) {
      return res.status(502).json({ error: `Unable to query live match data: ${err.message}` });
    }
  }));

  // --- Matches & Balls (Required contract + M2) ---
  app.get('/api/matches', asyncHandler(async (_req, res) => {
    const rows = await db.listMatches();
    const list = await Promise.all(rows.map((m) => formatMatchListItem(m, db)));
    res.json({ matches: list });
  }));

  app.get('/api/matches/:id', asyncHandler(async (req, res) => {
    const match = await db.getMatch(req.params.id);
    if (!match) return res.status(404).json({ error: 'Match not found' });
    const cycleBalls = await db.getCycleBalls(match.id, match.cycle);
    const scorecard = computeScorecard(match, cycleBalls);
    const summaries = await db.getInningsSummaries(match.id, match.cycle);
    res.json({ match: await formatMatchListItem(match, db), scorecard, summaries });
  }));

  app.get('/api/matches/:id/balls', asyncHandler(async (req, res) => {
    const match = await db.getMatch(req.params.id);
    if (!match) return res.status(404).json({ error: 'Match not found' });
    const since = req.query.since !== undefined ? Math.max(0, Number(req.query.since) || 0) : 0;
    const limit = Math.min(1000, Math.max(1, Number(req.query.limit) || 500));
    const balls = await db.getBallsSince(match.id, since, limit);
    res.json({
      matchId: match.id,
      cycle: match.cycle,
      since,
      lastSeq: await db.getLastSeq(match.id),
      balls
    });
  }));

  app.get('/api/matches/:id/summaries', asyncHandler(async (req, res) => {
    const match = await db.getMatch(req.params.id);
    if (!match) return res.status(404).json({ error: 'Match not found' });
    res.json({ summaries: await db.getInningsSummaries(match.id, match.cycle) });
  }));

  // --- Predictions & Leaderboard (Required contract + M4) ---
  app.get('/api/matches/:id/predictions', optionalAuth, asyncHandler(async (req, res) => {
    const match = await db.getMatch(req.params.id);
    if (!match) return res.status(404).json({ error: 'Match not found' });
    const cycleBalls = await db.getCycleBalls(match.id, match.cycle);
    const scorecard = computeScorecard(match, cycleBalls);
    const myPredictions = req.user ? await db.getUserPredictions(match.id, req.user.id, match.cycle) : [];
    const allHistory = req.user ? await db.getUserPredictions(match.id, req.user.id, null) : [];
    const totalPoints = allHistory.filter((p) => p.scored).reduce((acc, p) => acc + (p.points || 0), 0);

    res.json({
      matchId: match.id,
      cycle: match.cycle,
      buckets: PREDICTION_BUCKETS,
      currentInnings: scorecard.currentInnings,
      currentOver: scorecard.currentOver,
      nextPredictableOver: scorecard.nextPredictableOver,
      predictions: myPredictions,
      history: allHistory.slice(0, 20),
      totalPoints
    });
  }));

  app.post('/api/matches/:id/predictions', requireAuth, asyncHandler(async (req, res) => {
    const match = await db.getMatch(req.params.id);
    if (!match) return res.status(404).json({ error: 'Match not found' });

    const innings = Number(req.body?.innings);
    const over = Number(req.body?.over);
    const bucket = String(req.body?.bucket || '').trim();

    if (![1, 2].includes(innings)) {
      return res.status(400).json({ error: 'innings must be 1 or 2' });
    }
    if (!Number.isInteger(over) || over < 1 || over > match.overs_limit) {
      return res.status(400).json({ error: `over must be an integer between 1 and ${match.overs_limit}` });
    }
    if (!isValidBucket(bucket)) {
      return res.status(400).json({ error: 'bucket must be one of: 0-5, 6-10, 11+' });
    }

    const cycleBalls = await db.getCycleBalls(match.id, match.cycle);
    const scorecard = computeScorecard(match, cycleBalls);
    if (isOverLocked(scorecard, cycleBalls, innings, over)) {
      return res.status(409).json({
        error: `Over ${over} (Innings ${innings}) has already started and is locked`,
        code: 'OVER_LOCKED'
      });
    }

    try {
      const created = await db.createPrediction({
        matchId: match.id,
        cycle: match.cycle,
        userId: req.user.id,
        innings,
        over,
        bucket
      });

      const prediction = {
        id: created.id,
        matchId: created.match_id,
        cycle: created.cycle,
        userId: created.user_id,
        innings: created.innings,
        over: created.over_num,
        bucket: created.bucket,
        scored: false,
        points: null,
        createdAt: created.created_at
      };

      wsHub?.broadcast?.(match.id, {
        type: 'leaderboard',
        matchId: match.id,
        leaderboard: await db.getLeaderboard(match.id)
      });

      return res.status(201).json({ prediction });
    } catch (err) {
      if (String(err.message).includes('UNIQUE') || err.code === '23505') {
        return res.status(409).json({
          error: `You already submitted a prediction for Innings ${innings}, Over ${over}`,
          code: 'DUPLICATE_PREDICTION'
        });
      }
      throw err;
    }
  }));

  app.get('/api/matches/:id/leaderboard', asyncHandler(async (req, res) => {
    const match = await db.getMatch(req.params.id);
    if (!match) return res.status(404).json({ error: 'Match not found' });
    res.json({ matchId: match.id, leaderboard: await db.getLeaderboard(match.id) });
  }));

  // --- Fan Chat (Required contract + M5) ---
  const ALLOWED_REACTIONS = ['🔥', '🏏', '💯', '🎉', '😮', '👏', '❤️', '🙌'];

  app.post('/api/matches/:id/reaction', (req, res) => {
    const emoji = String(req.body?.emoji || '').trim();
    if (!ALLOWED_REACTIONS.includes(emoji)) {
      return res.status(400).json({ error: 'Unsupported reaction emoji' });
    }
    const clientKey = `${req.ip || 'anon'}:${req.params.id}`;
    const check = reactionRateLimiter.check(clientKey);
    if (!check.allowed) {
      res.setHeader('Retry-After', String(check.retryAfterSec));
      return res.status(429).json({
        error: `Slow down reactions. Try again in ${check.retryAfterSec}s.`,
        code: 'RATE_LIMITED',
        retryAfterSec: check.retryAfterSec
      });
    }
    const event = {
      type: 'reaction',
      matchId: req.params.id,
      emoji,
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      ts: Date.now()
    };
    wsHub?.broadcast?.(req.params.id, event);
    return res.status(201).json({ status: 'ok', reaction: event });
  });

  const REAL_ROOM_ID_RE = /^real:[a-zA-Z0-9_-]{1,64}$/;

  async function resolveChatRoom(rawId) {
    const id = String(rawId || '').trim();
    if (!id) return null;
    if (id === 'hub') {
      return { id: 'hub', isReal: false, isHub: true, maxMessages: config.chatMaxMessagesPerHub };
    }
    if (REAL_ROOM_ID_RE.test(id)) {
      return { id, isReal: true, isHub: false, maxMessages: config.chatMaxMessagesPerMatch };
    }
    const match = await db.getMatch(id);
    if (!match) return null;
    return { id: match.id, isReal: false, isHub: false, maxMessages: config.chatMaxMessagesPerMatch };
  }

  app.get('/api/matches/:id/chat', asyncHandler(async (req, res) => {
    const room = await resolveChatRoom(req.params.id);
    if (!room) return res.status(404).json({ error: 'Match not found' });
    const maxMessages = room.maxMessages;
    const limit = Math.min(maxMessages, Math.max(1, Number(req.query.limit) || maxMessages));
    res.json({
      matchId: room.id,
      maxMessages,
      messages: await db.getRecentChat(room.id, limit)
    });
  }));

  app.post('/api/matches/:id/chat', requireAuth, asyncHandler(async (req, res) => {
    const room = await resolveChatRoom(req.params.id);
    if (!room) return res.status(404).json({ error: 'Match not found' });

    const text = String(req.body?.text || '').trim();
    if (!text) return res.status(400).json({ error: 'Chat message text is required' });

    const rateKey = `${req.user.id}:${room.id}`;
    const limitCheck = chatRateLimiter.check(rateKey);
    if (!limitCheck.allowed) {
      res.setHeader('Retry-After', String(limitCheck.retryAfterSec));
      return res.status(429).json({
        error: `Rate limit exceeded: max ${config.chatRateLimitMax} messages per ${config.chatRateLimitWindowMs / 1000} seconds. Try again in ${limitCheck.retryAfterSec}s.`,
        code: 'RATE_LIMITED',
        retryAfterSec: limitCheck.retryAfterSec
      });
    }

    const mod = await ai.moderateChat(text);
    if (!mod.allowed) {
      return res.status(422).json({
        error: mod.reason || 'Message blocked by moderation',
        code: 'MODERATION_BLOCKED',
        source: mod.source
      });
    }

    const message = await db.insertChatMessage({
      matchId: room.id,
      userId: req.user.id,
      userName: req.user.name,
      userRole: req.user.role,
      text
    });

    wsHub?.broadcast?.(room.id, { type: 'chat', matchId: room.id, message });
    return res.status(201).json({ message, maxMessages: room.maxMessages });
  }));

  // --- Ask the Match (Required contract + M6b) ---
  app.post('/api/matches/:id/ask', optionalAuth, asyncHandler(async (req, res) => {
    const match = await db.getMatch(req.params.id);
    if (!match) return res.status(404).json({ error: 'Match not found' });

    const question = String(req.body?.question || '').trim();
    if (!question) return res.status(400).json({ error: 'question is required' });
    if (question.length > 400) return res.status(400).json({ error: 'question must be 400 characters or fewer' });

    const rateKey = `${req.user?.id || req.ip || 'anon'}:${match.id}`;
    const limitCheck = askRateLimiter.check(rateKey);
    if (!limitCheck.allowed) {
      res.setHeader('Retry-After', String(limitCheck.retryAfterSec));
      return res.status(429).json({
        error: `Rate limit exceeded: max ${config.chatRateLimitMax} questions per ${config.chatRateLimitWindowMs / 1000} seconds. Try again in ${limitCheck.retryAfterSec}s.`,
        code: 'RATE_LIMITED',
        retryAfterSec: limitCheck.retryAfterSec
      });
    }

    const cycleBalls = await db.getCycleBalls(match.id, match.cycle);
    const scorecard = computeScorecard(match, cycleBalls);
    const facts = buildMatchFacts(scorecard);
    const result = await ai.askMatch(question, facts);

    return res.json({
      answer: result.answer,
      refused: Boolean(result.refused),
      source: result.source,
      citations: result.citations || []
    });
  }));

  // --- Admin Simulation Control ---
  app.post('/api/matches/:id/simulate', requireAuth, requireRole('admin'), asyncHandler(async (req, res) => {
    if (!simulator) {
      return res.status(410).json({ error: 'Static match simulator has been removed; live world matches only.' });
    }
    const match = await db.getMatch(req.params.id);
    if (!match) return res.status(404).json({ error: 'Match not found' });

    const action = String(req.body?.action || 'ball').toLowerCase();
    const forcedEvent = req.body?.event ? String(req.body.event).toLowerCase() : null;

    if (action === 'pause') return res.json({ status: 'ok', simulator: simulator.pause() });
    if (action === 'resume') return res.json({ status: 'ok', simulator: simulator.resume() });
    if (action === 'interval') return res.json({ status: 'ok', simulator: simulator.setIntervalMs(req.body?.intervalMs) });
    if (action === 'reset') {
      const scorecard = await simulator.resetMatch(match.id);
      return res.json({ status: 'ok', scorecard, simulator: simulator.getStatus() });
    }
    if (action === 'over') {
      const results = [];
      for (let i = 0; i < 6; i += 1) {
        const step = await simulator.advanceBall(match.id, null, { autoLoop: true });
        if (!step) break;
        results.push(step.ball);
      }
      const updated = await db.getMatch(match.id);
      const lastBalls = await db.getCycleBalls(match.id, updated.cycle);
      return res.json({
        status: 'ok',
        ballsEmitted: results.length,
        lastBall: results[results.length - 1] || null,
        scorecard: computeScorecard(updated, lastBalls)
      });
    }

    const allowedEvents = ['dot', '0', '1', '2', '3', '4', '6', 'wicket', 'wide', 'noball'];
    const event = forcedEvent && allowedEvents.includes(forcedEvent) ? forcedEvent : null;
    const outcome = await simulator.advanceBall(match.id, event, { autoLoop: true });
    if (!outcome) return res.status(400).json({ error: 'Could not simulate next ball' });

    return res.json({
      status: 'ok',
      ball: outcome.ball,
      scorecard: outcome.scorecard,
      scoredOvers: outcome.scoredOvers
    });
  }));

  app.post('/api/matches/:id/push-subscribe', optionalAuth, asyncHandler(async (req, res) => {
    const sub = req.body?.subscription;
    if (!sub?.endpoint) return res.status(400).json({ error: 'Valid push subscription with endpoint is required' });
    await db.savePushSubscription({
      userId: req.user?.id || null,
      matchId: req.params.id,
      endpoint: sub.endpoint,
      subscription: sub
    });
    res.status(201).json({ status: 'subscribed' });
  }));

  if (!process.env.VERCEL) {
    const distDir = path.join(ROOT_DIR, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (req, res, next) => {
        if (req.path.startsWith('/api') || req.path.startsWith('/ws')) return next();
        res.sendFile(path.join(distDir, 'index.html'));
      });
    } else {
      app.get('/', (_req, res) => {
        res.json({ name: 'Krikbuzz Live API', status: 'ok', hint: 'Run "npm run build" to serve the web client from this port.' });
      });
    }
  }

  app.use((err, _req, res, _next) => {
    console.error('[api] Unhandled error:', err);
    if (err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Invalid JSON payload' });
    }
    res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}
