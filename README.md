# Krikbuzz Live

A real-time, mobile-first cricket match centre with sub-second WebSocket fan-out, lossless reconnect replay, over predictions with live leaderboard, AI-moderated fan chat, grounded AI commentary, **Ask the Match** Q&A, and PWA offline scorecard support.

## Architecture

```mermaid
flowchart LR
  subgraph Client["Web Client (React + Vite PWA)"]
    UI["Scoreboard, Feed, Predict, Chat, Ask AI, Stats"]
    SW["Service Worker (Offline Scorecard + Wicket Alerts)"]
    WSClient["Reconnecting WS Client (tracks lastSeq)"]
  end

  subgraph Server["Node.js API + WebSocket Hub"]
    API["Express REST API (/api/*)"]
    WSHub["ws Hub (/ws?matchId=...&since=...)"]
    SIM["Always-Live Demo Ball Simulator (<= 2.5s)"]
    AI["AI Service (Gemini/Groq/OpenRouter + Guardrails)"]
    PUB["Pub/Sub Adapter (Memory / Redis G1)"]
  end

  DB[(SQLite WAL Persistent Store)]
  Redis[(Redis Pub/Sub - Optional G1)]

  UI --> API
  WSClient <--> WSHub
  SIM --> DB
  SIM --> PUB
  SIM -. async non-blocking .-> AI
  AI -. commentary / summary .-> DB
  AI -. broadcast .-> PUB
  API --> DB
  API --> AI
  API --> PUB
  PUB <--> Redis
  PUB --> WSHub
```

### Stack
- **Frontend**: React 18, Vite, Lucide icons, bespoke mobile-first broadcast CSS (`tabular-nums`), Service Worker + Web App Manifest (PWA), Web Speech API (Voice Ask), Web Notifications API (Wicket alerts)
- **Backend**: Node.js 22+ (ESM), Express, `ws` (native WebSockets), built-in `node:sqlite` (WAL mode persistent database), `node:crypto` (`scrypt` password hashing + HMAC-SHA256 JWT)
- **Scaling (G1)**: Redis Pub/Sub adapter (`server/pubsub.js`) with Docker Compose running 2 API instances behind Redis (`docker-compose.yml`)
- **AI (M6 / G2)**: Pluggable provider (`gemini`, `groq`, `openrouter`, `openai`) with zero-key grounded deterministic fallback + numeric hallucination verifier

---

## Quick Start

Requires **Node.js >= 22.5** (for built-in `node:sqlite`).

```bash
npm install
npm run build
npm start
```

Open **http://localhost:3000** — the `demo` match is live immediately with a ball every **2.5 seconds**, looping continuously forever with strictly increasing `seq`.

### Development (with HMR)
```bash
# Terminal 1: API + WebSocket + Simulator on :3000
npm run dev

# Terminal 2: Vite client on :5173 (proxies /api and /ws to :3000)
npm run dev:client
```

### Scaled 2-Instance Deployment with Redis Pub/Sub (G1)
```bash
docker compose up --build
```
- `api-1` runs on `http://localhost:3001` (with simulator active)
- `api-2` runs on `http://localhost:3002` (simulator disabled; receives all balls/chat/commentary over Redis pub/sub and fans out to its connected WebSocket clients)

---

## Environment Variables

Copy `.env.example` to `.env`:
- `PORT` (default `3000`)
- `DB_PATH` (default `./data/krikbuzz.db`)
- `JWT_SECRET` (change in production!)
- `ADMIN_EMAIL` (default `admin@krikbuzz.live`)
- `ADMIN_PASSWORD` (default `AdminPass123!`)
- `SIM_INTERVAL_MS` (default `2500`, capped at `3000` to guarantee >= 1 ball every 3s)
- `DEMO_OVERS` (default `10`)
- `REDIS_URL` (optional; enables cross-instance Redis pub/sub)
- `CRICKETDATA_API_KEY` (optional; enables CricketData.org real-world live matches — otherwise auto-fetches the free keyless ESPNcricinfo RSS feed `static.cricinfo.com/rss/livescores.xml` with real Dec 24, 2026 fixture fallback)
- `WORLD_FEED_ENABLED` (default `true`)
- `AI_PROVIDER` (`auto` | `gemini` | `groq` | `openrouter` | `openai` | `mock`)
- Provider keys: `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`, `OPENAI_API_KEY`

---

## Required API & WebSocket Contract

| Endpoint | Auth | Description |
| --- | --- | --- |
| `GET /api/health` | Public | `{ "status": "ok", ... }` |
| `GET /api/world-matches` | Public | Real-world live/upcoming cricket matches (CricketData API → ESPNcricinfo RSS → real fixture cache; `?refresh=true` supported) |
| `POST /api/auth/signup` | Public | `{ email, password, name }` → `201 { token, user }` (always role `fan`) |
| `POST /api/auth/login` | Public | `{ email, password }` → `200 { token, user }` |
| `GET /api/matches` | Public | Lists matches (`demo` always live + `classic-t5` completed) |
| `GET /api/matches/:id/balls?since=<seq>` | Public | `{ balls: [...] }` strictly after `seq`, ascending |
| `WS /ws?matchId=<id>&since=<seq>` | Public | Streams `{ "type": "ball", "seq": ... }`; replays all missed balls before live ones |
| `POST /api/matches/:id/predictions` | Bearer | `{ innings, over, bucket }` (`0-5`, `6-10`, `11+`); `409` if locked/duplicate |
| `GET /api/matches/:id/leaderboard` | Public | Live scored leaderboard (10 exact, 3 adjacent, 0 otherwise) |
| `POST /api/matches/:id/chat` | Bearer | `{ text }`; rate-limited 5 msgs / 10s (`429`), AI-moderated (`422`) |
| `POST /api/matches/:id/ask` | Public | `{ question }` → `{ answer, refused, source, citations }` |
| `POST /api/matches/:id/simulate` | Admin only | `401` unauth, `403` fan, `200` admin (`ball`, `4`, `6`, `wicket`, `wide`, `noball`, `over`, `pause`, `resume`, `reset`) |

---

## Tests

```bash
# Unit + full API/WS contract test suite
npm test

# 50 simultaneous WebSocket clients (< 1s fan-out) + reconnect replay test
npm run test:load

# Everything
npm run test:all
```

---

## Features Checklist

- **M1 Auth & roles**: `scrypt` hashed passwords, HMAC-SHA256 JWT bearer tokens, public signup locked to `fan`, server-side `admin` enforcement on `/simulate`.
- **M2 Live feed & scorecard**: Sequenced balls (`seq` strictly monotonic across demo loop cycles), legal-only overs (wides/no-balls excluded), accurate CRR/RRR, batsmen, bowlers, extras, Fall of Wickets.
- **M3 Realtime & replay**: Pre-serialized WS broadcast, replay-before-live buffering with `seq` deduplication, heartbeat ping/pong, live latency pill.
- **M4 Predictions**: Locks automatically once any ball of the over is bowled, unique constraint `(match_id, cycle, user_id, innings, over_num)`, scored 10/3/0 on over completion, realtime leaderboard push.
- **M5 Fan chat**: Realtime per-match chat, sliding-window limiter (5 msgs / 10s → HTTP `429`), lexical + obfuscation + optional LLM moderation (HTTP `422`).
- **M6 AI**: Non-blocking async 1-line ball commentary; grounded **Ask the Match** with out-of-scope refusal & numeric verifier.
- **M7 Product quality**: Mobile-first bottom-tab layout, 3-column desktop command center, loading/empty/error states, ARIA live regions, skip link, keyboard Escape modal close, WCAG-friendly contrast.
- **G1**: Redis pub/sub horizontal scaling adapter + 2-instance `docker-compose.yml`.
- **G2**: AI innings summary with 3 grounded highlights emitted when each innings ends.
- **Bonus**: PWA offline scorecard (`manifest.json` + `sw.js` + cached snapshot banner), browser notifications for wickets, Voice **Ask the Match** (Web Speech API).

---

## Walkthrough Deep-Dive

### 1. How does a reconnecting fan get missed balls without gaps or duplicates?
- Every ball is written to SQLite with a strictly increasing per-match integer `seq` **before** it is broadcast. Even when the `demo` match loops into a new `cycle`, `seq` keeps incrementing forever so client cursors never become stale.
- The client persists `lastSeqRef.current` and reconnects to `/ws?matchId=<id>&since=<lastSeq>`.
- On connection, `server/wsHub.js` immediately enters **replay mode** (`client.replaying = true`):
  1. Any live balls emitted during replay are appended to `client.buffer` instead of being sent early.
  2. SQLite returns every row with `seq > since` in ascending order, streamed in batches of 500 with `replayed: true`.
  3. The server emits `{ type: "replay_complete", lastSeq }`.
  4. The server sorts `client.buffer` by `seq`, **drops any `seq <= client.lastSentSeq`** (deduplication), flushes the remaining live balls, and switches `client.replaying = false`.
- The client applies the same `seq <= lastSeqRef.current` guard defensively. Result: **strictly ordered, lossless, duplicate-free catch-up**.

### 2. How do you stop the AI from inventing stats?
Three-layer defense in `server/ai.js`:
1. **Verified Fact Sheet Injection**: `buildMatchFacts(scorecard)` computes every stat directly from stored SQLite deliveries (runs, wickets, overs, strike rate, economy, boundaries, extras, top scorers, fall of wickets). Only this JSON is ever passed to the LLM.
2. **Pre-generation Scope Guardrail**: Questions asking about unknowable or external data (weather, salaries, career totals outside this match, future match winner odds, trivia) are refused before hitting any LLM.
3. **Post-generation Numeric Verifier (`verifyAnswerNumbers`)**: Every numeric token in the LLM's response is extracted and checked against the exact set of numbers present in the fact sheet. If the LLM hallucinates even a single number, its response is discarded and replaced with the deterministic grounded answer generator.

### 3. What breaks first at 100,000 concurrent fans?
In order of failure on a single Node.js instance:
1. **WebSocket memory & OS file descriptors**: 100k TLS sockets consume ~2–4 GB RAM + hit default `ulimit -n` limits. *Fix*: horizontal fan-out tier (20–40 stateless WS edge nodes behind an L7 load balancer) connected via **Redis Pub/Sub** or NATS JetStream (`server/pubsub.js` already implements this pattern).
2. **Single-threaded fan-out CPU stall**: Iterating `100,000` `ws.send()` calls in one JS event-loop tick stalls heartbeats and HTTP requests. *Fix*: shard rooms across multiple workers/nodes (e.g., 2,500–5,000 sockets per node) and batch/pre-serialize payloads (already pre-serialized once per broadcast).
3. **Reconnect thundering herd (replay storm)**: If 100k fans drop briefly during a network blip and simultaneously hit `/ws?since=...` + `/api/matches/demo/balls`, SQLite gets hammered. *Fix*: client **jittered exponential backoff**, CDN-cached rolling snapshots, and an in-memory/Redis ring buffer of the last 200 balls per match so 99% of replays never touch the DB.
4. **Database write lock contention**: SQLite allows only one writer at a time, which breaks under concurrent chat + predictions from 100k fans. *Fix*: migrate to **PostgreSQL** (with PgBouncer + read replicas) and buffer chat/prediction writes through a queue (Redis Streams / Kafka).
5. **LLM API rate limits & cost**: Triggering commentary/Q&A/moderation per fan explodes token cost. *Fix*: commentary and innings summaries are generated **once per ball/innings** centrally and fanned out; Ask-the-Match answers are cached by normalized question + `lastSeq`; chat moderation runs cheap lexical rules first and only calls the LLM when ambiguous.
