import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..');

export const config = {
  host: process.env.HOST || '0.0.0.0',
  port: Number(process.env.PORT || 3000),
  nodeEnv: process.env.NODE_ENV || 'development',
  instanceId: process.env.INSTANCE_ID || `inst-${process.pid}`,
  dbPath: process.env.DB_PATH || path.join(ROOT_DIR, 'data', 'krikbuzz.db'),
  databaseUrl: process.env.DATABASE_URL || '',
  supabaseUrl: process.env.SUPABASE_URL || '',
  supabasePublishableKey: process.env.SUPABASE_PUBLISHABLE_KEY || '',
  jwtSecret: process.env.JWT_SECRET || 'krikbuzz-live-dev-secret-change-me-in-prod',
  jwtExpiresInSec: Number(process.env.JWT_EXPIRES_IN_SEC || 60 * 60 * 24 * 7),
  adminEmail: (process.env.ADMIN_EMAIL || 'admin@krikbuzz.live').toLowerCase(),
  adminPassword: process.env.ADMIN_PASSWORD || 'AdminPass123!',
  adminName: process.env.ADMIN_NAME || 'Match Director',
  simIntervalMs: Number(process.env.SIM_INTERVAL_MS || 2500),
  demoOvers: Number(process.env.DEMO_OVERS || 10),
  simAutostart: process.env.SIM_AUTOSTART !== 'false',
  redisUrl: process.env.REDIS_URL || '',
  aiProvider: (process.env.AI_PROVIDER || 'auto').toLowerCase(),
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
  groqApiKey: process.env.GROQ_API_KEY || '',
  groqModel: process.env.GROQ_MODEL || 'llama-3.1-8b-instant',
  openrouterApiKey: process.env.OPENROUTER_API_KEY || '',
  openrouterModel: process.env.OPENROUTER_MODEL || 'meta-llama/llama-3.1-8b-instruct:free',
  openaiApiKey: process.env.OPENAI_API_KEY || '',
  openaiModel: process.env.OPENAI_MODEL || 'gpt-4o-mini',
  openaiBaseUrl: (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, ''),
  cricketDataApiKey: process.env.CRICKETDATA_API_KEY || '',
  worldFeedEnabled: process.env.WORLD_FEED_ENABLED !== 'false',
  chatRateLimitMax: Number(process.env.CHAT_RATE_LIMIT_MAX || 5),
  chatRateLimitWindowMs: Number(process.env.CHAT_RATE_LIMIT_WINDOW_MS || 10_000),
  chatMaxMessagesPerMatch: Math.max(1, Number(process.env.CHAT_MAX_MESSAGES_PER_MATCH || 200)),
  chatMaxMessagesPerHub: Math.max(1, Number(process.env.CHAT_MAX_MESSAGES_PER_HUB || 500))
};
