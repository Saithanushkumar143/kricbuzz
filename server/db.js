import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { hashPassword } from './auth.js';
import { DEFAULT_ROSTERS, generateNextDelivery, normalizeBall, scorePrediction } from './cricket.js';

export function createDatabase(dbPath = config.dbPath) {
  if (dbPath !== ':memory:') {
    const dir = path.dirname(dbPath);
    fs.mkdirSync(dir, { recursive: true });
  }

  const sql = new DatabaseSync(dbPath);
  sql.exec('PRAGMA journal_mode = WAL;');
  sql.exec('PRAGMA foreign_keys = ON;');
  sql.exec('PRAGMA busy_timeout = 5000;');

  sql.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('fan', 'admin')) DEFAULT 'fan',
      created_at TEXT NOT NULL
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
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS balls (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      match_id TEXT NOT NULL,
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
      created_at TEXT NOT NULL,
      UNIQUE(match_id, seq),
      FOREIGN KEY(match_id) REFERENCES matches(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_balls_match_seq ON balls(match_id, seq);
    CREATE INDEX IF NOT EXISTS idx_balls_match_cycle ON balls(match_id, cycle, seq);

    CREATE TABLE IF NOT EXISTS predictions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      match_id TEXT NOT NULL,
      cycle INTEGER NOT NULL DEFAULT 1,
      user_id TEXT NOT NULL,
      innings INTEGER NOT NULL,
      over_num INTEGER NOT NULL,
      bucket TEXT NOT NULL CHECK(bucket IN ('0-5', '6-10', '11+')),
      points INTEGER,
      actual_runs INTEGER,
      actual_bucket TEXT,
      scored INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      scored_at TEXT,
      UNIQUE(match_id, cycle, user_id, innings, over_num),
      FOREIGN KEY(match_id) REFERENCES matches(id) ON DELETE CASCADE,
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_predictions_match ON predictions(match_id, cycle, innings, over_num);

    CREATE TABLE IF NOT EXISTS chat_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      match_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      user_name TEXT NOT NULL,
      user_role TEXT NOT NULL,
      text TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_chat_match ON chat_messages(match_id, id);

    CREATE TABLE IF NOT EXISTS innings_summaries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      match_id TEXT NOT NULL,
      cycle INTEGER NOT NULL,
      innings INTEGER NOT NULL,
      team TEXT NOT NULL,
      score_line TEXT NOT NULL,
      highlights_json TEXT NOT NULL,
      summary TEXT NOT NULL,
      source TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(match_id, cycle, innings),
      FOREIGN KEY(match_id) REFERENCES matches(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS push_subscriptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT,
      match_id TEXT,
      endpoint TEXT UNIQUE NOT NULL,
      subscription_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS world_commentary_cache (
      cache_key TEXT PRIMARY KEY,
      match_id TEXT NOT NULL,
      commentary_text TEXT NOT NULL,
      ai_source TEXT NOT NULL DEFAULT 'gemini',
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_world_comm_match ON world_commentary_cache(match_id, updated_at);
  `);

  ensureChatMessagesWithoutFk(sql);

  const getChatMaxKeep = (roomId) =>
    roomId === 'hub' ? config.chatMaxMessagesPerHub : config.chatMaxMessagesPerMatch;

  const db = {
    sql,
    close() {
      sql.close();
    },

    // --- Users ---
    createUser({ email, name, passwordHash, role = 'fan' }) {
      const id = crypto.randomUUID();
      const createdAt = new Date().toISOString();
      sql
        .prepare(
          `INSERT INTO users (id, email, name, password_hash, role, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`
        )
        .run(id, email.toLowerCase().trim(), name.trim(), passwordHash, role, createdAt);
      return db.getUserById(id);
    },

    getUserByEmail(email) {
      return sql.prepare('SELECT * FROM users WHERE email = ?').get(email.toLowerCase().trim()) || null;
    },

    getUserById(id) {
      return sql.prepare('SELECT * FROM users WHERE id = ?').get(id) || null;
    },

    // --- Matches ---
    listMatches() {
      return sql.prepare('SELECT * FROM matches ORDER BY CASE WHEN id = \'demo\' THEN 0 ELSE 1 END, created_at ASC').all();
    },

    getMatch(matchId) {
      return sql.prepare('SELECT * FROM matches WHERE id = ?').get(matchId) || null;
    },

    upsertMatch(m) {
      sql
        .prepare(
          `INSERT INTO matches (
            id, title, team_a, team_a_short, team_b, team_b_short, venue, format,
            overs_limit, status, cycle, batting_first, batting_second,
            team_a_roster, team_b_roster, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO NOTHING`
        )
        .run(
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
        );
      return db.getMatch(m.id);
    },

    updateMatchCycle(matchId, newCycle, status = 'live') {
      sql.prepare('UPDATE matches SET cycle = ?, status = ? WHERE id = ?').run(newCycle, status, matchId);
      return db.getMatch(matchId);
    },

    updateMatchStatus(matchId, status) {
      sql.prepare('UPDATE matches SET status = ? WHERE id = ?').run(status, matchId);
      return db.getMatch(matchId);
    },

    // --- Balls ---
    getNextSeq(matchId) {
      const row = sql.prepare('SELECT COALESCE(MAX(seq), 0) AS maxSeq FROM balls WHERE match_id = ?').get(matchId);
      return Number(row?.maxSeq || 0) + 1;
    },

    getLastSeq(matchId) {
      const row = sql.prepare('SELECT COALESCE(MAX(seq), 0) AS maxSeq FROM balls WHERE match_id = ?').get(matchId);
      return Number(row?.maxSeq || 0);
    },

    insertBall(ball) {
      sql
        .prepare(
          `INSERT INTO balls (
            match_id, cycle, seq, innings, over_num, ball_in_over, legal_ball_num, is_legal,
            batter, non_striker, bowler, runs_batter, runs_extras, runs_total, extra_type,
            is_wicket, wicket_type, dismissed_batter, fielder, score_runs, score_wickets,
            overs_display, run_rate, description, commentary, commentary_source, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          ball.match_id,
          ball.cycle,
          ball.seq,
          ball.innings,
          ball.over_num,
          ball.ball_in_over,
          ball.legal_ball_num,
          ball.is_legal,
          ball.batter,
          ball.non_striker,
          ball.bowler,
          ball.runs_batter,
          ball.runs_extras,
          ball.runs_total,
          ball.extra_type,
          ball.is_wicket,
          ball.wicket_type,
          ball.dismissed_batter,
          ball.fielder,
          ball.score_runs,
          ball.score_wickets,
          ball.overs_display,
          ball.run_rate,
          ball.description,
          ball.commentary,
          ball.commentary_source,
          ball.created_at
        );
      return normalizeBall(
        sql.prepare('SELECT * FROM balls WHERE match_id = ? AND seq = ?').get(ball.match_id, ball.seq)
      );
    },

    getBallsSince(matchId, sinceSeq = 0, limit = 500) {
      const safeSince = Math.max(0, Number(sinceSeq) || 0);
      const rows = sql
        .prepare('SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC LIMIT ?')
        .all(matchId, safeSince, limit);
      return rows.map(normalizeBall);
    },

    getCycleBalls(matchId, cycle) {
      return sql
        .prepare('SELECT * FROM balls WHERE match_id = ? AND cycle = ? ORDER BY seq ASC')
        .all(matchId, cycle);
    },

    updateBallCommentary(matchId, seq, commentary, source = 'grounded') {
      sql
        .prepare('UPDATE balls SET commentary = ?, commentary_source = ? WHERE match_id = ? AND seq = ?')
        .run(commentary, source, matchId, seq);
    },

    // --- Predictions ---
    createPrediction({ matchId, cycle, userId, innings, over, bucket }) {
      const createdAt = new Date().toISOString();
      sql
        .prepare(
          `INSERT INTO predictions (match_id, cycle, user_id, innings, over_num, bucket, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .run(matchId, cycle, userId, innings, over, bucket, createdAt);
      return sql
        .prepare(
          'SELECT * FROM predictions WHERE match_id = ? AND cycle = ? AND user_id = ? AND innings = ? AND over_num = ?'
        )
        .get(matchId, cycle, userId, innings, over);
    },

    getUserPredictions(matchId, userId, cycle = null) {
      const rows =
        cycle !== null
          ? sql
              .prepare(
                'SELECT * FROM predictions WHERE match_id = ? AND user_id = ? AND cycle = ? ORDER BY innings DESC, over_num DESC'
              )
              .all(matchId, userId, cycle)
          : sql
              .prepare(
                'SELECT * FROM predictions WHERE match_id = ? AND user_id = ? ORDER BY cycle DESC, innings DESC, over_num DESC'
              )
              .all(matchId, userId);
      return rows.map((r) => ({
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

    scoreCompletedOverPredictions(matchId, cycle, innings, over, actualRuns) {
      const pending = sql
        .prepare(
          'SELECT * FROM predictions WHERE match_id = ? AND cycle = ? AND innings = ? AND over_num = ? AND scored = 0'
        )
        .all(matchId, cycle, innings, over);
      if (pending.length === 0) return [];

      const updateStmt = sql.prepare(
        `UPDATE predictions
         SET points = ?, actual_runs = ?, actual_bucket = ?, scored = 1, scored_at = ?
         WHERE id = ?`
      );
      const now = new Date().toISOString();
      const results = [];
      for (const pred of pending) {
        const { points, actualBucket } = scorePrediction(pred.bucket, actualRuns);
        updateStmt.run(points, actualRuns, actualBucket, now, pred.id);
        results.push({
          id: pred.id,
          userId: pred.user_id,
          innings,
          over,
          bucket: pred.bucket,
          actualRuns,
          actualBucket,
          points
        });
      }
      return results;
    },

    getLeaderboard(matchId) {
      const rows = sql
        .prepare(
          `SELECT
             u.id AS userId,
             u.name AS name,
             COUNT(p.id) AS totalPredictions,
             SUM(CASE WHEN p.scored = 1 THEN 1 ELSE 0 END) AS scoredPredictions,
             SUM(CASE WHEN p.points = 10 THEN 1 ELSE 0 END) AS exactHits,
             SUM(CASE WHEN p.points = 3 THEN 1 ELSE 0 END) AS closeHits,
             COALESCE(SUM(CASE WHEN p.scored = 1 THEN p.points ELSE 0 END), 0) AS points
           FROM predictions p
           JOIN users u ON u.id = p.user_id
           WHERE p.match_id = ?
           GROUP BY u.id, u.name
           ORDER BY points DESC, exactHits DESC, closeHits DESC, totalPredictions DESC, u.name ASC
           LIMIT 50`
        )
        .all(matchId);

      return rows.map((r, idx) => ({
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
    pruneChatMessages(matchId, maxKeep = getChatMaxKeep(matchId)) {
      const keep = Math.max(1, Math.floor(Number(maxKeep) || getChatMaxKeep(matchId)));
      const info = sql
        .prepare(
          `DELETE FROM chat_messages
           WHERE match_id = ?
             AND id <= COALESCE(
               (SELECT id FROM chat_messages WHERE match_id = ? ORDER BY id DESC LIMIT 1 OFFSET ?),
               -1
             )`
        )
        .run(matchId, matchId, keep);
      return Number(info?.changes || 0);
    },

    insertChatMessage({ matchId, userId, userName, userRole, text }) {
      const createdAt = new Date().toISOString();
      const result = sql
        .prepare(
          `INSERT INTO chat_messages (match_id, user_id, user_name, user_role, text, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`
        )
        .run(matchId, userId, userName, userRole, text, createdAt);
      db.pruneChatMessages(matchId, getChatMaxKeep(matchId));
      return {
        id: Number(result.lastInsertRowid),
        matchId,
        userId,
        userName,
        userRole,
        text,
        createdAt
      };
    },

    getRecentChat(matchId, limit = getChatMaxKeep(matchId)) {
      const maxKeep = getChatMaxKeep(matchId);
      const safeLimit = Math.min(
        maxKeep,
        Math.max(1, Math.floor(Number(limit) || maxKeep))
      );
      const rows = sql
        .prepare('SELECT * FROM chat_messages WHERE match_id = ? ORDER BY id DESC LIMIT ?')
        .all(matchId, safeLimit);
      return rows.reverse().map((r) => ({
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
    saveInningsSummary({ matchId, cycle, innings, team, scoreLine, highlights, summary, source }) {
      const createdAt = new Date().toISOString();
      sql
        .prepare(
          `INSERT INTO innings_summaries (
            match_id, cycle, innings, team, score_line, highlights_json, summary, source, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(match_id, cycle, innings) DO UPDATE SET
            score_line = excluded.score_line,
            highlights_json = excluded.highlights_json,
            summary = excluded.summary,
            source = excluded.source`
        )
        .run(matchId, cycle, innings, team, scoreLine, JSON.stringify(highlights), summary, source, createdAt);
      return db.getInningsSummary(matchId, cycle, innings);
    },

    getInningsSummary(matchId, cycle, innings) {
      const r = sql
        .prepare('SELECT * FROM innings_summaries WHERE match_id = ? AND cycle = ? AND innings = ?')
        .get(matchId, cycle, innings);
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

    getInningsSummaries(matchId, cycle) {
      return sql
        .prepare('SELECT * FROM innings_summaries WHERE match_id = ? AND cycle = ? ORDER BY innings ASC')
        .all(matchId, cycle)
        .map((r) => ({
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

    // --- Push subscriptions ---
    savePushSubscription({ userId, matchId, endpoint, subscription }) {
      sql
        .prepare(
          `INSERT INTO push_subscriptions (user_id, match_id, endpoint, subscription_json, created_at)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(endpoint) DO UPDATE SET match_id = excluded.match_id, subscription_json = excluded.subscription_json`
        )
        .run(userId || null, matchId || 'demo', endpoint, JSON.stringify(subscription), new Date().toISOString());
    },

    // --- Shared temporary world match commentary cache ---
    getCachedWorldCommentary(matchId) {
      const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const rows = sql
        .prepare(
          `SELECT cache_key, commentary_text, ai_source, updated_at
           FROM world_commentary_cache
           WHERE match_id = ? AND updated_at >= ?
           ORDER BY updated_at DESC
           LIMIT 150`
        )
        .all(String(matchId), cutoff);
      const out = {};
      for (const r of rows) {
        out[r.cache_key] = {
          text: r.commentary_text,
          aiSource: r.ai_source,
          updatedAt: r.updated_at
        };
      }
      return out;
    },

    saveCachedWorldCommentary(entries = []) {
      if (!Array.isArray(entries) || entries.length === 0) return;
      const nowIso = new Date().toISOString();
      const stmt = sql.prepare(
        `INSERT INTO world_commentary_cache (cache_key, match_id, commentary_text, ai_source, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(cache_key) DO UPDATE SET
           commentary_text = excluded.commentary_text,
           ai_source = excluded.ai_source,
           updated_at = excluded.updated_at`
      );
      for (const entry of entries) {
        if (!entry?.cacheKey || !entry?.matchId || !entry?.text) continue;
        stmt.run(String(entry.cacheKey), String(entry.matchId), String(entry.text), String(entry.aiSource || 'gemini'), nowIso);
      }
      // Prune temporary entries older than 24h
      const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      sql.prepare('DELETE FROM world_commentary_cache WHERE updated_at < ?').run(cutoff);
    }
  };

  const overLimit = sql
    .prepare('SELECT match_id, COUNT(*) AS cnt FROM chat_messages GROUP BY match_id')
    .all();
  for (const row of overLimit) {
    const maxKeep = getChatMaxKeep(row.match_id);
    if (Number(row.cnt) > maxKeep) {
      db.pruneChatMessages(row.match_id, maxKeep);
    }
  }

  seedDefaults(db);
  return db;
}

function ensureChatMessagesWithoutFk(sql) {
  const fks = sql.prepare('PRAGMA foreign_key_list(chat_messages)').all();
  if (!fks.length) return;
  sql.exec('PRAGMA foreign_keys = OFF;');
  try {
    sql.exec('BEGIN;');
    sql.exec(`
      CREATE TABLE chat_messages_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        match_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        user_name TEXT NOT NULL,
        user_role TEXT NOT NULL,
        text TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      INSERT INTO chat_messages_new (id, match_id, user_id, user_name, user_role, text, created_at)
      SELECT id, match_id, user_id, user_name, user_role, text, created_at FROM chat_messages;
      DROP TABLE chat_messages;
      ALTER TABLE chat_messages_new RENAME TO chat_messages;
      CREATE INDEX IF NOT EXISTS idx_chat_match ON chat_messages(match_id, id);
    `);
    sql.exec('COMMIT;');
  } catch (err) {
    try { sql.exec('ROLLBACK;'); } catch { /* ignore */ }
    throw err;
  } finally {
    sql.exec('PRAGMA foreign_keys = ON;');
  }
}

function seedDefaults(db) {
  // Seed admin user
  if (!db.getUserByEmail(config.adminEmail)) {
    db.createUser({
      email: config.adminEmail,
      name: config.adminName,
      passwordHash: hashPassword(config.adminPassword),
      role: 'admin'
    });
  }

  // Seed always-live demo match
  const demoMatch = db.upsertMatch({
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

  // Seed a classic completed 5-over match so match selector & Ask the Match have rich completed data
  const classic = db.upsertMatch({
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

  // Deterministic pseudo-RNG to populate classic-t5 once
  if (db.getLastSeq(classic.id) === 0) {
    let seed = 421987;
    const rng = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
    let safety = 0;
    while (safety < 90) {
      safety += 1;
      const cycleBalls = db.getCycleBalls(classic.id, classic.cycle);
      const nextSeq = db.getNextSeq(classic.id);
      const ball = generateNextDelivery(classic, cycleBalls, nextSeq, null, rng);
      if (!ball) break;
      ball.commentary = `${ball.batter} faces ${ball.bowler}: ${ball.is_wicket ? 'Big breakthrough!' : ball.runs_batter >= 4 ? 'Cracking boundary!' : ball.runs_total === 0 ? 'Tight line and length.' : `Moves the score to ${ball.score_runs}/${ball.score_wickets}.`}`;
      ball.commentary_source = 'grounded';
      db.insertBall(ball);
    }
  }

  // Seed 2 initial balls in demo only if brand new? No, starting with 2–3 balls already in play makes first load feel vibrant,
  // OR starting at 0.3 overs lets visitors immediately see live stats AND open over-2 prediction!
  if (db.getLastSeq(demoMatch.id) === 0) {
    let seed = 20261224;
    const rng = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
    const presetEvents = ['4', '1', '6'];
    for (const ev of presetEvents) {
      const cycleBalls = db.getCycleBalls(demoMatch.id, demoMatch.cycle);
      const nextSeq = db.getNextSeq(demoMatch.id);
      const ball = generateNextDelivery(demoMatch, cycleBalls, nextSeq, ev, rng);
      if (!ball) break;
      ball.commentary =
        ev === '6'
          ? `Huge strike by ${ball.batter}! Clears the ropes cleanly against ${ball.bowler}.`
          : ev === '4'
          ? `Crisp timing from ${ball.batter}, races away to the boundary off ${ball.bowler}.`
          : `Smart single by ${ball.batter}, keeps the board ticking against ${ball.bowler}.`;
      ball.commentary_source = 'grounded';
      db.insertBall(ball);
    }
  }
}
