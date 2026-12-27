import http from 'node:http';
import os from 'node:os';
import { config } from './config.js';
import { createDatabase } from './db.js';
import { createDatabasePostgres } from './dbPostgres.js';
import { createAIService } from './ai.js';
import { createPubSub } from './pubsub.js';
import { createWsHub } from './wsHub.js';
import { createSimulator } from './simulator.js';
import { createApp } from './app.js';
import { createLiveStreamPoller, createWorldMatchesService } from './worldMatches.js';

function getNetworkAddresses(port) {
  const urls = [];
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      const isV4 = net.family === 'IPv4' || net.family === 4;
      if (isV4 && !net.internal) {
        urls.push({ name, address: net.address, url: `http://${net.address}:${port}` });
      }
    }
  }
  return urls;
}

export async function startServer(overrides = {}) {
  const host = overrides.host ?? config.host;
  const port = overrides.port ?? config.port;
  const dbPath = overrides.dbPath ?? config.dbPath;
  const databaseUrl = overrides.databaseUrl !== undefined ? overrides.databaseUrl : overrides.dbPath ? '' : config.databaseUrl;
  const simAutostart = overrides.simAutostart ?? config.simAutostart;
  const redisUrl = overrides.redisUrl ?? config.redisUrl;

  let db;
  if (databaseUrl) {
    try {
      db = await createDatabasePostgres(databaseUrl);
      console.log('[db] Connected to Supabase PostgreSQL');
    } catch (err) {
      console.warn(`[db] Supabase Postgres unavailable (${err.message}), falling back to local SQLite.`);
      db = createDatabase(dbPath);
    }
  } else {
    db = createDatabase(dbPath);
  }

  const ai = createAIService();
  const pubsub = await createPubSub({ redisUrl, instanceId: config.instanceId });
  const worldMatchesService = createWorldMatchesService({ ai, db });

  const server = http.createServer();
  const wsHub = createWsHub({ server, db, pubsub, worldMatchesService });
  const livePoller = createLiveStreamPoller({ worldMatchesService, wsHub, intervalMs: 2500 });
  const simulator = createSimulator({ db, wsHub, ai });
  const app = createApp({ db, wsHub, simulator, ai, pubsub, worldMatchesService, livePoller });

  server.on('request', app);

  await new Promise((resolve) => server.listen(port, host, resolve));
  const address = server.address();
  const actualPort = typeof address === 'object' && address ? address.port : port;
  const networkUrls = getNetworkAddresses(actualPort);

  if (simAutostart) {
    simulator.start();
    livePoller.start();
  }

  console.log(
    `[krikbuzz] Server ready (db=${db.kind || 'sqlite'}, instance=${config.instanceId}, pubsub=${pubsub.getMode()}, ai=${ai.getProviderName()})`
  );
  console.log(`  ➜  Local:   http://localhost:${actualPort}`);
  for (const n of networkUrls) {
    console.log(`  ➜  Network: ${n.url} (${n.name})`);
  }

  async function stop() {
    simulator.stop();
    livePoller.stop();
    wsHub.close();
    await pubsub.close();
    await new Promise((resolve) => server.close(resolve));
    await db.close();
  }

  return { server, host, port: actualPort, networkUrls, db, wsHub, simulator, ai, pubsub, stop };
}

const isMain = process.argv[1] && process.argv[1].endsWith('index.js');
if (isMain) {
  let instance;
  startServer().then((srv) => {
    instance = srv;
  });

  const shutdown = async () => {
    if (instance) await instance.stop();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
