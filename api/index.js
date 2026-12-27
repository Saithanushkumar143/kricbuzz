import express from 'express';
import cors from 'cors';
import { answerRealMatchQuestion, createWorldMatchesService } from '../server/worldMatches.js';
import { createAIService } from '../server/ai.js';
import { createApp } from '../server/app.js';
import { createSimulator } from '../server/simulator.js';
import { createPubSub } from '../server/pubsub.js';
import { createDatabasePostgres } from '../server/dbPostgres.js';

const ai = createAIService();
const worldMatchesService = createWorldMatchesService({ ai });

let fullAppPromise = null;

async function getFullApp() {
  if (fullAppPromise) return fullAppPromise;

  fullAppPromise = (async () => {
    // 1. Prefer Supabase PostgreSQL when DATABASE_URL is configured (durable across serverless invocations!)
    if (process.env.DATABASE_URL) {
      try {
        const db = await createDatabasePostgres(process.env.DATABASE_URL);
        worldMatchesService.setDb?.(db);
        const pubsub = await createPubSub({ redisUrl: process.env.REDIS_URL || '' });
        const wsHub = {
          broadcast: () => {},
          getStats: () => ({ totalConnections: 0, byMatch: {}, pubsubMode: 'serverless' })
        };
        const simulator = createSimulator({ db, wsHub, ai });
        return createApp({ db, wsHub, simulator, ai, pubsub, worldMatchesService });
      } catch (err) {
        console.warn('[vercel] Supabase Postgres init failed:', err.message);
      }
    }

    // 2. Fallback to /tmp SQLite if available
    try {
      const { createDatabase } = await import('../server/db.js');
      const db = createDatabase('/tmp/krikbuzz.db');
      worldMatchesService.setDb?.(db);
      const pubsub = await createPubSub({ redisUrl: process.env.REDIS_URL || '' });
      const wsHub = {
        broadcast: () => {},
        getStats: () => ({ totalConnections: 0, byMatch: {}, pubsubMode: 'serverless' })
      };
      const simulator = createSimulator({ db, wsHub, ai });
      return createApp({ db, wsHub, simulator, ai, pubsub, worldMatchesService });
    } catch (err) {
      console.warn('[vercel] SQLite unavailable, serving real-world live routes only:', err.message);
    }

    // 3. Stateless fallback serving real world live cricket scores
    const fallback = express();
    fallback.use(cors());
    fallback.use(express.json({ limit: '256kb' }));

    fallback.get('/api/health', (_req, res) => {
      res.json({ status: 'ok', runtime: 'vercel-serverless', db: 'none' });
    });
    fallback.get('/api/world-matches', async (req, res) => {
      res.json(await worldMatchesService.getWorldMatches({ forceRefresh: req.query.refresh === 'true' }));
    });
    fallback.get('/api/world-matches/:id', async (req, res) => {
      try {
        const detail = await worldMatchesService.getMatchDetail(req.params.id, { forceRefresh: req.query.refresh === 'true' });
        res.json({ match: detail });
      } catch (e) {
        res.status(502).json({ error: e.message });
      }
    });
    fallback.post('/api/world-matches/:id/ask', async (req, res) => {
      const question = String(req.body?.question || '').trim();
      if (!question) return res.status(400).json({ error: 'question is required' });
      try {
        const detail = await worldMatchesService.getMatchDetail(req.params.id, { forceRefresh: false });
        const qaResult = await ai.askRealMatch(question, detail, answerRealMatchQuestion);
        res.json({ ...qaResult, feedSource: detail.source, updatedAt: detail.updatedAt });
      } catch (e) {
        res.status(502).json({ error: e.message });
      }
    });
    fallback.get('/api/matches', (_req, res) => res.json({ matches: [] }));
    fallback.get('/api/matches/:id/balls', (_req, res) => res.json({ balls: [], lastSeq: 0 }));
    fallback.get('/api/matches/:id/chat', (_req, res) => res.json({ messages: [] }));
    fallback.get('/api/matches/:id/leaderboard', (_req, res) => res.json({ leaderboard: [] }));
    fallback.get('/api/matches/:id/summaries', (_req, res) => res.json({ summaries: [] }));
    fallback.get('/api/matches/:id/predictions', (_req, res) => res.json({ predictions: [], history: [], totalPoints: 0 }));
    fallback.use('/api/*', (_req, res) => {
      res.status(503).json({ error: 'Add DATABASE_URL (Supabase Postgres) in Vercel Environment Variables to enable persistent accounts, chat, and predictions.' });
    });
    return fallback;
  })();

  return fullAppPromise;
}

export default async function handler(req, res) {
  const app = await getFullApp();
  return app(req, res);
}
