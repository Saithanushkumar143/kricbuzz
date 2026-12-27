# Krikbuzz Live

A real-time, mobile-first live cricket match centre powered by live international/domestic cricket feeds, isolated per-match internet win predictions, Gemini-powered live commentary & Match Q&A, real-time fan chat/Hub, and a personalized **For You** feed.

See [ARCHITECTURE.md](./ARCHITECTURE.md) for the system diagram, database schema, and engineering trade-offs.

---

## Setup

Requires **Node.js >= 22.5**.

```bash
npm install
cp .env.example .env
npm run build
npm start
```

Open **http://localhost:3000** (or run `npm run dev` + `npm run dev:client` for HMR development).

### `.env.example`

See [`.env.example`](./.env.example) for all supported variables:
- `PORT`, `NODE_ENV`, `DB_PATH` (local SQLite path)
- `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` (optional PostgreSQL persistence for Vercel/serverless)
- `JWT_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME`
- `WORLD_FEED_ENABLED`, `CRICKETDATA_API_KEY`, `REDIS_URL`
- `AI_PROVIDER` (`auto` | `gemini` | `grounded`), `GEMINI_API_KEY`, `GEMINI_MODEL` (`gemini-3.5-flash-lite`)

---

## Test Logins

- **Fan account**: Sign up via the UI **Sign In → Sign up** tab or `POST /api/auth/signup` (`{ email, password, name }`). Public signup always assigns role `fan`.
- **Admin account** (configured via `.env` / `.env.example`):
  - Email: `admin@krikbuzz.live`
  - Password: `AdminPass123!`

---

## Feature Status

| Area | Status | Notes |
| --- | --- | --- |
| Live World Matches & Series | Implemented | Live scores, ball-by-ball overs, batters/bowlers, scorecards, and tour/league grouping from live ESPN/Cricinfo feeds (no static/demo matches) |
| Isolated Match Predictions | Implemented | Per-`matchId` live win probability pulled from Cricbuzz Live Predictor / ESPN Predictor with clean fallback |
| For You & Recently Opened | Implemented | Default landing tab showing personalized/live matches first followed by Recently Opened matches and Recommended Series |
| Gemini Live Commentary | Implemented | `gemini-3.5-flash-lite` 1-line delivery enrichment with shared DB cache (`world_commentary_cache`) across all users |
| Match Q&A (`Ask`) | Implemented | `POST /api/world-matches/:id/ask` grounded strictly in live match JSON + `verifyAnswerNumbers` hallucination guardrail |
| Fan Chat & Live Hub | Implemented | Per-match chat (200-msg cap) + isolated Hub room (500-msg cap) with floating reactions, rate limiting (`429`), and moderation (`422`) |
| Footer Event Alerts & PWA | Implemented | Deduplicated footer pop-up alerts for `4`, `6`, `W`, and `NB` + offline-capable PWA & session snapshot hydration |
| Multi-Instance Scaling | Implemented | Optional Redis Pub/Sub adapter (`server/pubsub.js`) + `docker-compose.yml` |

---

## AI Usage Log

- **Provider & Model**: Google Gemini Free API (`gemini-3.5-flash-lite` with fallback to `gemini-2.5-flash-lite`).
- **Scope**: `GEMINI_API_KEY` is used **only** for:
  1. **Live Ball Commentary** (`generateRealBallCommentary` in `server/ai.js`), cached in `world_commentary_cache` so all viewers of a match share the same commentary without duplicate API calls.
  2. **Match Q&A** (`askRealMatch` in `server/ai.js`, `POST /api/world-matches/:id/ask`).
- **Hallucination Guardrails**: Every LLM response is checked by `verifyAnswerNumbers(answer, facts)` against the verified live match JSON; out-of-scope questions are refused before calling Gemini, and any ungrounded number falls back to the deterministic answer engine.

---

## Required API & WebSocket Contract

| Endpoint | Auth | Description |
| --- | --- | --- |
| `GET /api/health` | Public | `{ "status": "ok", ... }` |
| `GET /api/world-matches` | Public | Real-world live, upcoming, and completed matches + cached latest ball & prediction |
| `GET /api/world-matches/:id` | Public | Live match detail, batters/bowlers, scorecard, commentary, and isolated `prediction` |
| `POST /api/world-matches/:id/ask` | Public | Grounded Match Q&A powered by Gemini + numeric verifier (rate-limited `429`) |
| `POST /api/auth/signup` | Public | `{ email, password, name }` → `201 { token, user }` (role locked to `fan`) |
| `POST /api/auth/login` | Public | `{ email, password }` → `200 { token, user }` |
| `GET /api/matches` | Public | Lists persisted DB matches |
| `GET /api/matches/:id/balls?since=<seq>` | Public | `{ balls: [...] }` strictly after `seq`, ascending |
| `WS /ws?matchId=<id>&since=<seq>` | Public | WebSocket hub with ordered replay-before-live + real-time match push |
| `POST /api/matches/:id/predictions` | Bearer | `{ innings, over, bucket }` (`0-5`, `6-10`, `11+`); `409` if locked/duplicate |
| `GET /api/matches/:id/leaderboard` | Public | Live scored prediction leaderboard |
| `POST /api/matches/:id/chat` | Bearer | `{ text }`; rate-limited 5 msgs / 10s (`429`), moderated (`422`) |
| `POST /api/matches/:id/ask` | Public | `{ question }` → `{ answer, refused, source, citations }` |
| `POST /api/matches/:id/simulate` | Admin only | Enforces `401`/`403` auth; returns `410` (static simulator removed) |

---

## Tests

```bash
npm test
```

Runs unit, contract, and DOM invariant suites (`tests/cricket.unit.test.js`, `tests/api.contract.test.js`, `tests/logos.dom.test.js`).
