import http from 'node:http';
import { config } from './config.js';
import { createDatabase } from './db.js';
import { createAIService } from './ai.js';
import { createPubSub } from './pubsub.js';
import { createWsHub } from './wsHub.js';
import { createSimulator } from './simulator.js';
import { createApp } from './app.js';

export async function startServer(overrides = {}) {
  const port = overrides.port ?? config.port;
  const dbPath = overrides.dbPath ?? config.dbPath;
  const simAutostart = overrides.simAutostart ?? config.simAutostart;
  const redisUrl = overrides.redisUrl ?? config.redisUrl;

  const db = createDatabase(dbPath);
  const ai = createAIService();
  const pubsub = await createPubSub({ redisUrl, instanceId: config.instanceId });

  const server = http.createServer();
  const wsHub = createWsHub({ server, db, pubsub });
  const simulator = createSimulator({ db, wsHub, ai });
  const app = createApp({ db, wsHub, simulator, ai, pubsub });

  server.on('request', app);

  await new Promise((resolve) => server.listen(port, resolve));
  const address = server.address();
  const actualPort = typeof address === 'object' && address ? address.port : port;

  if (simAutostart) {
    simulator.start();
  }

  console.log(
    `[krikbuzz] Server ready on http://localhost:${actualPort} (instance=${config.instanceId}, pubsub=${pubsub.getMode()}, ai=${ai.getProviderName()})`
  );

  async function stop() {
    simulator.stop();
    wsHub.close();
    await pubsub.close();
    await new Promise((resolve) => server.close(resolve));
    db.close();
  }

  return { server, port: actualPort, db, wsHub, simulator, ai, pubsub, stop };
}

// Run directly if invoked via `node server/index.js`
const isMain = process.argv[1] && process.argv[1].endsWith('index.js');
if (isMain) {
  let instance;
  startServer().then((srv) => {
    instance = srv;
  });

  const shutdown = async () => {
    if (instance) {
      await instance.stop();
    }
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
