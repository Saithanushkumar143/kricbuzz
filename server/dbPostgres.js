import pg from 'pg';
import crypto from 'node:crypto';
import { config } from './config.js';
import { hashPassword } from './auth.js';
import { DEFAULT_ROSTERS, generateNextDelivery, normalizeBall, scorePrediction } from './cricket.js';

const { Pool } = pg;

export function sanitizePostgresUrl(rawUrl) {
  if (!rawUrl) return '';
  // If user pasted postgresql://postgres:Pass@Word@host:5432/db (unencoded @ in password), encode it safely
  const schemeMatch = rawUrl.match(/^(postgres(?:ql)?:\/\/)([^:]+):(.+)@([^@]+)$/i);
  if (schemeMatch && schemeMatch[3].includes('@') && !schemeMatch[3].includes('%40')) {
    return `${schemeMatch[1]}${schemeMatch[2]}:${encodeURIComponent(schemeMatch[3])}@${schemeMatch[4]}`;
  }
  return rawUrl;
}

export async function createDatabasePostgres(rawConnectionString = config.databaseUrl) {
  const connectionString = sanitizePostgresUrl(rawConnectionString);
  const pool = new Pool({
    connectionString,
    ssl: connectionString.includes('localhost') || connectionString.includes('127.0.0.1')
      ? false
      : { rejectUnauthorized: false },
    max: Number(process.env.PG_POOL_MAX || 8),
    idleTimeoutMillis: 20_000,
    connectionTimeoutMillis: 10_000
  });

  // Ensure schema exists idempotently
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('fan', 'admin')) DEFAULT 'fan',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS matches (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      team_a TEXT NOT NULL,
      team_a_short TEXT NOT NULL,
      team_b TEXT NOT NULL,
      team_b_short TEXT NOT NULL,
      venue TEXT NOT NULL,
      format TEXT NOT NULL DEFAULT 'T10',
      overs_limit INTEGER NOT NULL DEFAULT 10,
      status TEXT NOT NULL DEFAULT 'live',
      cycle INTEGER NOT NULL DEFAULT 1,
      batting_first TEXT NOT NULL,
      batting_second TEXT NOT NULL,
      team_a_roster TEXT NOT NULL,
      team_b_roster TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS balls (
      id SERIAL PRIMARY KEY,
      match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
      cycle INTEGER NOT NULL DEFAULT 1,
      seq INTEGER NOT NULL,
      innings INTEGER NOT NULL,
      over_num INTEGER NOT NULL,
      ball_in_over INTEGER NOT NULL,
      legal_ball_num INTEGER NOT NULL,
      is_legal INTEGER NOT NULL,
      batter TEXT NOT NULL,
      non_striker TEXT NOT NULL,
      bowler TEXT NOT NULL,
      runs_batter INTEGER NOT NULL DEFAULT 0,
      runs_extras INTEGER NOT NULL DEFAULT 0,
      runs_total INTEGER NOT NULL DEFAULT 0,
      extra_type TEXT,
      is_wicket INTEGER NOT NULL DEFAULT 0,
      wicket_type TEXT,
      dismissed_batter TEXT,
      fielder TEXT,
      score_runs INTEGER NOT NULL,
      score_wickets INTEGER NOT NULL,
      overs_display TEXT NOT NULL,
      run_rate REAL NOT NULL,
      description TEXT NOT NULL,
      commentary TEXT,
      commentary_source TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(match_id, seq)
    );

    CREATE INDEX IF NOT EXISTS idx_balls_match_seq ON balls(match_id, seq);
    CREATE INDEX IF NOT EXISTS idx_balls_match_cycle ON balls(match_id, cycle, seq);

    CREATE TABLE IF NOT EXISTS predictions (
      id SERIAL PRIMARY KEY,
      match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
      cycle INTEGER NOT NULL DEFAULT 1,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      innings INTEGER NOT NULL,
      over_num INTEGER NOT NULL,
      bucket TEXT NOT NULL CHECK (bucket IN ('0-5', '6-10', '11+')),
      points INTEGER,
      actual_runs INTEGER,
      actual_bucket TEXT,
      scored INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      scored_at TIMESTAMPTZ,
      UNIQUE(match_id, cycle, user_id, innings, over_num)
    );

    CREATE INDEX IF NOT EXISTS idx_predictions_match ON predictions(match_id, cycle, innings, over_num);

    CREATE TABLE IF NOT EXISTS chat_messages (
      id SERIAL PRIMARY KEY,
      match_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      user_name TEXT NOT NULL,
      user_role TEXT NOT NULL,
      text TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_chat_match ON chat_messages(match_id, id);

    CREATE TABLE IF NOT EXISTS innings_summaries (
      id SERIAL PRIMARY KEY,
      match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
      cycle INTEGER NOT NULL,
      innings INTEGER NOT NULL,
      team TEXT NOT NULL,
      score_line TEXT NOT NULL,
      highlights_json TEXT NOT NULL,
      summary TEXT NOT NULL,
      source TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(match_id, cycle, innings)
    );

    CREATE TABLE IF NOT EXISTS push_subscriptions (
      id SERIAL PRIMARY KEY,
      user_id TEXT,
      match_id TEXT,
      endpoint TEXT UNIQUE NOT NULL,
      subscription_json TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS world_commentary_cache (
      cache_key TEXT PRIMARY KEY,
      match_id TEXT NOT NULL,
      commentary_text TEXT NOT NULL,
      ai_source TEXT NOT NULL DEFAULT 'gemini',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_world_comm_match ON world_commentary_cache(match_id, updated_at DESC);
  `);

  // Allow separate discussion rooms for real-world matches (e.g. real:<cricinfoId>)
  await pool.query('ALTER TABLE chat_messages DROP CONSTRAINT IF EXISTS chat_messages_match_id_fkey;');

  // Security best practice on Supabase: enable RLS so public publishable-key PostgREST cannot read/write sensitive tables directly
  await pool.query(`
    ALTER TABLE users ENABLE ROW LEVEL SECURITY;
    ALTER TABLE matches ENABLE ROW LEVEL SECURITY;
    ALTER TABLE balls ENABLE ROW LEVEL SECURITY;
    ALTER TABLE predictions ENABLE ROW LEVEL SECURITY;
    ALTER TABLE chat_messages ENABLE ROW LEVEL SECURITY;
    ALTER TABLE innings_summaries ENABLE ROW LEVEL SECURITY;
    ALTER TABLE push_subscriptions ENABLE ROW LEVEL SECURITY;
    ALTER TABLE world_commentary_cache ENABLE ROW LEVEL SECURITY;
  `);

  const getChatMaxKeep = (roomId) =>
    roomId === 'hub' ? config.chatMaxMessagesPerHub : config.chatMaxMessagesPerMatch;

  const db = {
    kind: 'postgres',
    pool,

    async close() {
      await pool.end();
    },

    // --- Users ---
    async createUser({ email, name, passwordHash, role = 'fan' }) {
      const id = crypto.randomUUID();
      const createdAt = new Date().toISOString();
      const res = await pool.query(
        `INSERT INTO users (id, email, name, password_hash, role, created_at)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING *`,
        [id, email.toLowerCase().trim(), name.trim(), passwordHash, role, createdAt]
      );
      return res.rows[0];
    },

    async getUserByEmail(email) {
      const res = await pool.query('SELECT * FROM users WHERE email = $1 LIMIT 1', [email.toLowerCase().trim()]);
      return res.rows[0] || null;
    },

    async getUserById(id) {
      const res = await pool.query('SELECT * FROM users WHERE id = $1 LIMIT 1', [id]);
      return res.rows[0] || null;
    },

    // --- Matches ---
    async listMatches() {
      const res = await pool.query(
        `SELECT * FROM matches ORDER BY CASE WHEN id = 'demo' THEN 0 ELSE 1 END, created_at ASC`
      );
      return res.rows;
    },

    async getMatch(matchId) {
      const res = await pool.query('SELECT * FROM matches WHERE id = $1 LIMIT 1', [matchId]);
      return res.rows[0] || null;
    },

    async upsertMatch(m) {
      await pool.query(
        `INSERT INTO matches (
          id, title, team_a, team_a_short, team_b, team_b_short, venue, format,
          overs_limit, status, cycle, batting_first, batting_second,
          team_a_roster, team_b_roster, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
        ON CONFLICT (id) DO NOTHING`,
        [
          m.id,
          m.title,
          m.team_a,
          m.team_a_short,
          m.team_b,
          m.team_b_short,
          m.venue,
          m.format,
          m.overs_limit,
          m.status,
          m.cycle || 1,
          m.batting_first,
          m.batting_second,
          JSON.stringify(m.team_a_roster),
          JSON.stringify(m.team_b_roster),
          m.created_at || new Date().toISOString()
        ]
      );
      return db.getMatch(m.id);
    },

    async updateMatchCycle(matchId, newCycle, status = 'live') {
      await pool.query('UPDATE matches SET cycle = $1, status = $2 WHERE id = $3', [newCycle, status, matchId]);
      return db.getMatch(matchId);
    },

    async updateMatchStatus(matchId, status) {
      await pool.query('UPDATE matches SET status = $1 WHERE id = $2', [status, matchId]);
      return db.getMatch(matchId);
    },

    // --- Balls ---
    async getNextSeq(matchId) {
      const res = await pool.query('SELECT COALESCE(MAX(seq), 0)::int AS max_seq FROM balls WHERE match_id = $1', [matchId]);
      return Number(res.rows[0]?.max_seq || 0) + 1;
    },

    async getLastSeq(matchId) {
      const res = await pool.query('SELECT COALESCE(MAX(seq), 0)::int AS max_seq FROM balls WHERE match_id = $1', [matchId]);
      return Number(res.rows[0]?.max_seq || 0);
    },

    async insertBall(ball) {
      const res = await pool.query(
        `INSERT INTO balls (
          match_id, cycle, seq, innings, over_num, ball_in_over, legal_ball_num, is_legal,
          batter, non_striker, bowler, runs_batter, runs_extras, runs_total, extra_type,
          is_wicket, wicket_type, dismissed_batter, fielder, score_runs, score_wickets,
          overs_display, run_rate, description, commentary, commentary_source, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27)
        RETURNING *`,
        [
          ball.match_id, ball.cycle, ball.seq, ball.innings, ball.over_num, ball.ball_in_over,
          ball.legal_ball_num, ball.is_legal, ball.batter, ball.non_striker, ball.bowler,
          ball.runs_batter, ball.runs_extras, ball.runs_total, ball.extra_type, ball.is_wicket,
          ball.wicket_type, ball.dismissed_batter, ball.fielder, ball.score_runs, ball.score_wickets,
          ball.overs_display, ball.run_rate, ball.description, ball.commentary, ball.commentary_source,
          ball.created_at
        ]
      );
      return normalizeBall(res.rows[0]);
    },

    async getBallsSince(matchId, sinceSeq = 0, limit = 500) {
      const safeSince = Math.max(0, Number(sinceSeq) || 0);
      const res = await pool.query(
        'SELECT * FROM balls WHERE match_id = $1 AND seq > $2 ORDER BY seq ASC LIMIT $3',
        [matchId, safeSince, limit]
      );
      return res.rows.map(normalizeBall);
    },

    async getCycleBalls(matchId, cycle) {
      const res = await pool.query(
        'SELECT * FROM balls WHERE match_id = $1 AND cycle = $2 ORDER BY seq ASC',
        [matchId, cycle]
      );
      return res.rows;
    },

    async updateBallCommentary(matchId, seq, commentary, source = 'grounded') {
      await pool.query(
        'UPDATE balls SET commentary = $1, commentary_source = $2 WHERE match_id = $3 AND seq = $4',
        [commentary, source, matchId, seq]
      );
    },

    // --- Predictions ---
    async createPrediction({ matchId, cycle, userId, innings, over, bucket }) {
      const createdAt = new Date().toISOString();
      try {
        const res = await pool.query(
          `INSERT INTO predictions (match_id, cycle, user_id, innings, over_num, bucket, created_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7)
           RETURNING *`,
          [matchId, cycle, userId, innings, over, bucket, createdAt]
        );
        return res.rows[0];
      } catch (err) {
        if (err.code === '23505') {
          const dup = new Error('UNIQUE constraint failed');
          dup.code = '23505';
          throw dup;
        }
        throw err;
      }
    },

    async getUserPredictions(matchId, userId, cycle = null) {
      const res =
        cycle !== null
          ? await pool.query(
              'SELECT * FROM predictions WHERE match_id = $1 AND user_id = $2 AND cycle = $3 ORDER BY innings DESC, over_num DESC',
              [matchId, userId, cycle]
            )
          : await pool.query(
              'SELECT * FROM predictions WHERE match_id = $1 AND user_id = $2 ORDER BY cycle DESC, innings DESC, over_num DESC',
              [matchId, userId]
            );
      return res.rows.map((r) => ({
        id: r.id,
        matchId: r.match_id,
        cycle: r.cycle,
        innings: r.innings,
        over: r.over_num,
        bucket: r.bucket,
        points: r.points,
        actualRuns: r.actual_runs,
        actualBucket: r.actual_bucket,
        scored: Boolean(r.scored),
        createdAt: r.created_at,
        scoredAt: r.scored_at
      }));
    },

    async scoreCompletedOverPredictions(matchId, cycle, innings, over, actualRuns) {
      const pending = await pool.query(
        'SELECT * FROM predictions WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over_num = $4 AND scored = 0',
        [matchId, cycle, innings, over]
      );
      if (pending.rows.length === 0) return [];

      const now = new Date().toISOString();
      const results = [];
      for (const pred of pending.rows) {
        const { points, actualBucket } = scorePrediction(pred.bucket, actualRuns);
        await pool.query(
          `UPDATE predictions
           SET points = $1, actual_runs = $2, actual_bucket = $3, scored = 1, scored_at = $4
           WHERE id = $5`,
          [points, actualRuns, actualBucket, now, pred.id]
        );
        results.push({ id: pred.id, userId: pred.user_id, innings, over, bucket: pred.bucket, actualRuns, actualBucket, points });
      }
      return results;
    },

    async getLeaderboard(matchId) {
      const res = await pool.query(
        `SELECT
           u.id AS "userId",
           u.name AS name,
           COUNT(p.id)::int AS "totalPredictions",
           SUM(CASE WHEN p.scored = 1 THEN 1 ELSE 0 END)::int AS "scoredPredictions",
           SUM(CASE WHEN p.points = 10 THEN 1 ELSE 0 END)::int AS "exactHits",
           SUM(CASE WHEN p.points = 3 THEN 1 ELSE 0 END)::int AS "closeHits",
           COALESCE(SUM(CASE WHEN p.scored = 1 THEN p.points ELSE 0 END), 0)::int AS points
         FROM predictions p
         JOIN users u ON u.id = p.user_id
         WHERE p.match_id = $1
         GROUP BY u.id, u.name
         ORDER BY points DESC, "exactHits" DESC, "closeHits" DESC, "totalPredictions" DESC, u.name ASC
         LIMIT 50`,
        [matchId]
      );
      return res.rows.map((r, idx) => ({
        rank: idx + 1,
        userId: r.userId,
        name: r.name,
        points: Number(r.points || 0),
        totalPredictions: Number(r.totalPredictions || 0),
        scoredPredictions: Number(r.scoredPredictions || 0),
        exactHits: Number(r.exactHits || 0),
        closeHits: Number(r.closeHits || 0)
      }));
    },

    // --- Chat ---
    async pruneChatMessages(matchId, maxKeep = getChatMaxKeep(matchId)) {
      const keep = Math.max(1, Math.floor(Number(maxKeep) || getChatMaxKeep(matchId)));
      const res = await pool.query(
        `DELETE FROM chat_messages
         WHERE match_id = $1
           AND id <= COALESCE(
             (SELECT id FROM chat_messages WHERE match_id = $1 ORDER BY id DESC LIMIT 1 OFFSET $2),
             -1
           )`,
        [matchId, keep]
      );
      return Number(res.rowCount || 0);
    },

    async insertChatMessage({ matchId, userId, userName, userRole, text }) {
      const createdAt = new Date().toISOString();
      const res = await pool.query(
        `INSERT INTO chat_messages (match_id, user_id, user_name, user_role, text, created_at)
         VALUES ($1,$2,$3,$4,$5,$6)
         RETURNING *`,
        [matchId, userId, userName, userRole, text, createdAt]
      );
      await db.pruneChatMessages(matchId, getChatMaxKeep(matchId));
      const r = res.rows[0];
      return {
        id: r.id,
        matchId: r.match_id,
        userId: r.user_id,
        userName: r.user_name,
        userRole: r.user_role,
        text: r.text,
        createdAt: r.created_at
      };
    },

    async getRecentChat(matchId, limit = getChatMaxKeep(matchId)) {
      const maxKeep = getChatMaxKeep(matchId);
      const safeLimit = Math.min(
        maxKeep,
        Math.max(1, Math.floor(Number(limit) || maxKeep))
      );
      const res = await pool.query(
        'SELECT * FROM chat_messages WHERE match_id = $1 ORDER BY id DESC LIMIT $2',
        [matchId, safeLimit]
      );
      return res.rows.reverse().map((r) => ({
        id: r.id,
        matchId: r.match_id,
        userId: r.user_id,
        userName: r.user_name,
        userRole: r.user_role,
        text: r.text,
        createdAt: r.created_at
      }));
    },

    // --- Innings summaries (G2) ---
    async saveInningsSummary({ matchId, cycle, innings, team, scoreLine, highlights, summary, source }) {
      const createdAt = new Date().toISOString();
      await pool.query(
        `INSERT INTO innings_summaries (
          match_id, cycle, innings, team, score_line, highlights_json, summary, source, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
        ON CONFLICT (match_id, cycle, innings) DO UPDATE SET
          score_line = EXCLUDED.score_line,
          highlights_json = EXCLUDED.highlights_json,
          summary = EXCLUDED.summary,
          source = EXCLUDED.source`,
        [matchId, cycle, innings, team, scoreLine, JSON.stringify(highlights), summary, source, createdAt]
      );
      return db.getInningsSummary(matchId, cycle, innings);
    },

    async getInningsSummary(matchId, cycle, innings) {
      const res = await pool.query(
        'SELECT * FROM innings_summaries WHERE match_id = $1 AND cycle = $2 AND innings = $3 LIMIT 1',
        [matchId, cycle, innings]
      );
      const r = res.rows[0];
      if (!r) return null;
      return {
        matchId: r.match_id,
        cycle: r.cycle,
        innings: r.innings,
        team: r.team,
        scoreLine: r.score_line,
        highlights: JSON.parse(r.highlights_json || '[]'),
        summary: r.summary,
        source: r.source,
        createdAt: r.created_at
      };
    },

    async getInningsSummaries(matchId, cycle) {
      const res = await pool.query(
        'SELECT * FROM innings_summaries WHERE match_id = $1 AND cycle = $2 ORDER BY innings ASC',
        [matchId, cycle]
      );
      return res.rows.map((r) => ({
        matchId: r.match_id,
        cycle: r.cycle,
        innings: r.innings,
        team: r.team,
        scoreLine: r.score_line,
        highlights: JSON.parse(r.highlights_json || '[]'),
        summary: r.summary,
        source: r.source,
        createdAt: r.created_at
      }));
    },

    async savePushSubscription({ userId, matchId, endpoint, subscription }) {
      await pool.query(
        `INSERT INTO push_subscriptions (user_id, match_id, endpoint, subscription_json, created_at)
         VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (endpoint) DO UPDATE SET match_id = EXCLUDED.match_id, subscription_json = EXCLUDED.subscription_json`,
        [userId || null, matchId || 'demo', endpoint, JSON.stringify(subscription), new Date().toISOString()]
      );
    },

    async getCachedWorldCommentary(matchId) {
      const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const res = await pool.query(
        `SELECT cache_key, commentary_text, ai_source, updated_at
         FROM world_commentary_cache
         WHERE match_id = $1 AND updated_at >= $2
         ORDER BY updated_at DESC
         LIMIT 150`,
        [String(matchId), cutoff]
      );
      const out = {};
      for (const r of res.rows) {
        out[r.cache_key] = {
          text: r.commentary_text,
          aiSource: r.ai_source,
          updatedAt: r.updated_at instanceof Date ? r.updated_at.toISOString() : String(r.updated_at)
        };
      }
      return out;
    },

    async saveCachedWorldCommentary(entries = []) {
      if (!Array.isArray(entries) || entries.length === 0) return;
      const nowIso = new Date().toISOString();
      for (const entry of entries) {
        if (!entry?.cacheKey || !entry?.matchId || !entry?.text) continue;
        await pool.query(
          `INSERT INTO world_commentary_cache (cache_key, match_id, commentary_text, ai_source, updated_at)
           VALUES ($1,$2,$3,$4,$5)
           ON CONFLICT (cache_key) DO UPDATE SET
             commentary_text = EXCLUDED.commentary_text,
             ai_source = EXCLUDED.ai_source,
             updated_at = EXCLUDED.updated_at`,
          [String(entry.cacheKey), String(entry.matchId), String(entry.text), String(entry.aiSource || 'gemini'), nowIso]
        );
      }
      const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      await pool.query('DELETE FROM world_commentary_cache WHERE updated_at < $1', [cutoff]);
    }
  };

  const overLimit = await pool.query(
    'SELECT match_id, COUNT(*)::int AS cnt FROM chat_messages GROUP BY match_id'
  );
  for (const row of overLimit.rows) {
    const maxKeep = getChatMaxKeep(row.match_id);
    if (Number(row.cnt) > maxKeep) {
      await db.pruneChatMessages(row.match_id, maxKeep);
    }
  }

  await seedPostgresDefaults(db);
  return db;
}

async function seedPostgresDefaults(db) {
  if (!(await db.getUserByEmail(config.adminEmail))) {
    await db.createUser({
      email: config.adminEmail,
      name: config.adminName,
      passwordHash: hashPassword(config.adminPassword),
      role: 'admin'
    });
  }

  const demoMatch = await db.upsertMatch({
    id: 'demo',
    title: 'India XI vs Australia XI · T10 Live',
    team_a: DEFAULT_ROSTERS.india.name,
    team_a_short: DEFAULT_ROSTERS.india.short,
    team_b: DEFAULT_ROSTERS.australia.name,
    team_b_short: DEFAULT_ROSTERS.australia.short,
    venue: 'Wankhede Stadium, Mumbai',
    format: 'T10',
    overs_limit: config.demoOvers,
    status: 'live',
    cycle: 1,
    batting_first: DEFAULT_ROSTERS.india.short,
    batting_second: DEFAULT_ROSTERS.australia.short,
    team_a_roster: DEFAULT_ROSTERS.india.players,
    team_b_roster: DEFAULT_ROSTERS.australia.players
  });

  if ((await db.getLastSeq(demoMatch.id)) === 0) {
    let seed = 20261224;
    const rng = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
    for (const ev of ['4', '1', '6']) {
      const cycleBalls = await db.getCycleBalls(demoMatch.id, demoMatch.cycle);
      const nextSeq = await db.getNextSeq(demoMatch.id);
      const ball = generateNextDelivery(demoMatch, cycleBalls, nextSeq, ev, rng);
      if (!ball) break;
      ball.commentary =
        ev === '6'
          ? `Huge strike by ${ball.batter}! Clears the ropes cleanly against ${ball.bowler}.`
          : ev === '4'
          ? `Crisp timing from ${ball.batter}, races away to the boundary off ${ball.bowler}.`
          : `Smart single by ${ball.batter}, keeps the board ticking against ${ball.bowler}.`;
      ball.commentary_source = 'grounded';
      await db.insertBall(ball);
    }
  }

  const classic = await db.upsertMatch({
    id: 'classic-t5',
    title: 'Bengaluru Blitz vs Chennai Kings · Super 5',
    team_a: DEFAULT_ROSTERS.bengaluru.name,
    team_a_short: DEFAULT_ROSTERS.bengaluru.short,
    team_b: DEFAULT_ROSTERS.chennai.name,
    team_b_short: DEFAULT_ROSTERS.chennai.short,
    venue: 'M. Chinnaswamy Stadium, Bengaluru',
    format: 'T5',
    overs_limit: 5,
    status: 'completed',
    cycle: 1,
    batting_first: DEFAULT_ROSTERS.bengaluru.short,
    batting_second: DEFAULT_ROSTERS.chennai.short,
    team_a_roster: DEFAULT_ROSTERS.bengaluru.players,
    team_b_roster: DEFAULT_ROSTERS.chennai.players
  });

  if ((await db.getLastSeq(classic.id)) === 0) {
    let seed = 421987;
    const rng = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
    for (let i = 0; i < 60; i += 1) {
      const cycleBalls = await db.getCycleBalls(classic.id, classic.cycle);
      const nextSeq = await db.getNextSeq(classic.id);
      const ball = generateNextDelivery(classic, cycleBalls, nextSeq, null, rng);
      if (!ball) break;
      ball.commentary = `${ball.batter} faces ${ball.bowler}: ${ball.is_wicket ? 'Big breakthrough!' : ball.runs_batter >= 4 ? 'Cracking boundary!' : `Score ${ball.score_runs}/${ball.score_wickets}.`}`;
      ball.commentary_source = 'grounded';
      await db.insertBall(ball);
    }
  }
}
