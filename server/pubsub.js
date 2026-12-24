import { EventEmitter } from 'node:events';
import { config } from './config.js';

const CHANNEL = 'krikbuzz:realtime';

/**
 * Pub/Sub abstraction supporting single-instance in-memory fan-out
 * AND horizontal scaling across multiple instances via Redis Pub/Sub (G1).
 */
export async function createPubSub({ redisUrl = config.redisUrl, instanceId = config.instanceId } = {}) {
  const localBus = new EventEmitter();
  localBus.setMaxListeners(100);

  let mode = 'memory';
  let pubClient = null;
  let subClient = null;

  if (redisUrl) {
    try {
      const redis = await import('redis');
      pubClient = redis.createClient({ url: redisUrl });
      subClient = pubClient.duplicate();

      pubClient.on('error', (err) => console.error('[pubsub] Redis pub error:', err.message));
      subClient.on('error', (err) => console.error('[pubsub] Redis sub error:', err.message));

      await Promise.all([pubClient.connect(), subClient.connect()]);
      await subClient.subscribe(CHANNEL, (raw) => {
        try {
          const envelope = JSON.parse(raw);
          // Skip own local echoes because publish() already delivered locally with zero hop latency
          if (envelope.origin === instanceId) return;
          localBus.emit('message', envelope.matchId, envelope.payload);
        } catch (err) {
          console.error('[pubsub] Failed to parse Redis message:', err.message);
        }
      });
      mode = 'redis';
      console.log(`[pubsub] Connected to Redis pub/sub (${instanceId})`);
    } catch (err) {
      console.warn(`[pubsub] Redis unavailable (${err.message}), falling back to in-memory bus.`);
      mode = 'memory';
      pubClient = null;
      subClient = null;
    }
  }

  return {
    getMode() {
      return mode;
    },

    subscribe(handler) {
      localBus.on('message', handler);
      return () => localBus.off('message', handler);
    },

    publish(matchId, payload) {
      // Deliver locally immediately for sub-10ms latency
      localBus.emit('message', matchId, payload);

      // Fan out to peer instances via Redis when enabled (G1)
      if (mode === 'redis' && pubClient?.isOpen) {
        const envelope = JSON.stringify({ origin: instanceId, matchId, payload });
        pubClient.publish(CHANNEL, envelope).catch((err) => {
          console.error('[pubsub] Redis publish error:', err.message);
        });
      }
    },

    async close() {
      try {
        if (subClient?.isOpen) await subClient.quit();
        if (pubClient?.isOpen) await pubClient.quit();
      } catch {
        // ignore close errors
      }
    }
  };
}
