# Architecture — Krikbuzz Live

## System Diagram

```mermaid
flowchart LR
  subgraph Client["Web Client (React + Vite PWA)"]
    UI["For You, Matches, Series, Live Match, Hub, Profile"]
    SC["Session Cache (sessionId + localStorage snapshots)"]
    Alerts["Footer Event Alerts (4 / 6 / W / NB)"]
    WSClient["Reconnecting WS + SSE / Polling"]
  end

  subgraph Server["Node.js / Vercel Serverless API"]
    API["Express REST API (/api/*)"]
    WSHub["WebSocket Hub (/ws?matchId=...&since=...)"]
    WM["World Matches Service + Per-Match Predictor"]
    AI["Gemini AI Service (Commentary & Q&A + Verifier)"]
    PUB["Pub/Sub Adapter (Memory / Redis)"]
  end

  Upstream["Live Feeds (ESPN Cricket API + Cricbuzz Predictor)"]
  Gemini["Google Gemini Free API (gemini-3.5-flash-lite)"]
  DB[("SQLite WAL (local) / Supabase PostgreSQL (prod)")]

  UI --> SC
  UI --> API
  WSClient <--> WSHub
  WM --> Upstream
  WM --> AI
  AI --> Gemini
  WM --> DB
  API --> DB
  API --> PUB
  PUB --> WSHub
```

## Data Model

Persistent tables implemented identically in both SQLite (`server/db.js`) and PostgreSQL (`server/dbPostgres.js`):

| Table | Purpose | Key Columns |
| --- | --- | --- |
| `users` | Fan & admin accounts (`scrypt` password hashes) | `id`, `email`, `name`, `password_hash`, `role` (`fan` \| `admin`) |
| `matches` | Match metadata & rosters | `id`, `title`, `team_a`, `team_b`, `format`, `overs_limit`, `status`, `cycle` |
| `balls` | Sequenced ball-by-ball records | `match_id`, `seq` (unique per match), `innings`, `over_num`, `runs_total`, `is_wicket`, `commentary` |
| `predictions` | Over bucket predictions (`0-5`, `6-10`, `11+`) | `match_id`, `cycle`, `user_id`, `innings`, `over_num`, `bucket`, `points` |
| `chat_messages` | Per-match (`real:<id>`) & isolated `hub` chat rooms | `id`, `match_id`, `user_id`, `user_name`, `user_role`, `text`, `created_at` |
| `innings_summaries` | Grounded innings summary highlights | `match_id`, `cycle`, `innings`, `highlights_json`, `summary`, `source` |
| `push_subscriptions` | Web Push subscriptions for wicket alerts | `user_id`, `match_id`, `endpoint`, `subscription_json` |
| `world_commentary_cache` | Shared 24h temporary cache for live & Gemini commentary | `cache_key` (PK), `match_id`, `commentary_text`, `ai_source`, `updated_at` |

## Key Trade-offs

1. **Shared DB Commentary Cache (`world_commentary_cache`) vs. Per-User LLM Calls**
   - *Choice*: Persist enriched delivery commentary in `world_commentary_cache` keyed by `${matchId}:${ballId}:${event}` with 24h pruning.
   - *Why*: If User A opens a match and triggers Gemini commentary, User B on another browser or serverless instance receives the exact same commentary from the database with zero extra Gemini quota usage.

2. **Gemini Scoped Strictly to Commentary & Q&A**
   - *Choice*: `moderateChat` and `generateInningsSummary` run deterministically on the server; only live ball commentary and Match Q&A call Gemini (`gemini-3.5-flash-lite`), protected by `verifyAnswerNumbers` so ungrounded stats are rejected.
   - *Why*: Keeps chat moderation sub-millisecond (`422`) and preserves free-tier Gemini RPM/RPD for user-facing commentary and Q&A.

3. **Client Session ID & Instant Snapshot Hydration**
   - *Choice*: Generate a browser `sessionId` (`X-Krikbuzz-Session`) and cache `worldData` + per-match snapshots in `localStorage`.
   - *Why*: On cold Vercel serverless starts, returning users immediately see their previously cached live matches and scorecards while fresh live data loads in the background.

4. **Isolated Per-Match Internet Prediction**
   - *Choice*: Fetch and cache win probabilities strictly keyed by `matchId` from live upstream predictors (Cricbuzz Live Predictor / ESPN Predictor), with local heuristic fallback only when upstream has no published odds.
   - *Why*: Prevents prediction state from leaking across matches and clearly labels external predictor provenance.

5. **Dual DB Adapter (SQLite WAL + Supabase PostgreSQL)**
   - *Choice*: Zero-config SQLite (`node:sqlite`) locally/in tests and `pg` Pool (`DATABASE_URL`) with RLS enabled on Supabase in production.
   - *Why*: Serverless functions on Vercel have ephemeral filesystems; PostgreSQL preserves users, chat rooms, and shared commentary across deployments and cold starts.
