// Redis cache layer. Values are stored as JSON strings with an expiry (TTL).
//
// The cache is optional: if Redis is down, every call fails FAST (instead of
// waiting), so the API falls back to PostgreSQL and keeps working.
const { createClient } = require('redis');

const OP_TIMEOUT_MS = 1000;

// Rejects if a Redis call takes longer than `ms`
function withTimeout(promise, ms = OP_TIMEOUT_MS) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`redis timeout after ${ms}ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function createCache(cfg) {
  const client = createClient({
    socket: {
      host: cfg.host,
      port: cfg.port,
      connectTimeout: 3000,
      // Keep retrying with a growing delay (max 3s) if Redis restarts.
      reconnectStrategy: (retries) => Math.min(retries * 200, 3000),
    },
    password: cfg.password || undefined,
    // While disconnected, fail commands immediately instead of queueing them
    // (a queued command would make the HTTP request hang).
    disableOfflineQueue: true,
  });

  let lastError = '';
  client.on('error', (err) => {
    // Log each distinct error once, not on every reconnect attempt
    if (err.message !== lastError) console.error('[redis] error:', err.message);
    lastError = err.message;
  });
  client.on('ready', () => {
    if (lastError) console.log('[redis] reconnected');
    lastError = '';
  });

  return {
    async connect() {
      if (!client.isOpen) await withTimeout(client.connect(), 5000);
    },
    async ping() {
      return (await withTimeout(client.ping())) === 'PONG';
    },
    async get(key) {
      const raw = await withTimeout(client.get(key));
      return raw ? JSON.parse(raw) : null;
    },
    async set(key, value, ttlSeconds) {
      await withTimeout(client.set(key, JSON.stringify(value), { EX: ttlSeconds }));
    },
    async del(key) {
      await withTimeout(client.del(key));
    },
    async incr(key) {
      return withTimeout(client.incr(key));
    },
    async close() {
      if (client.isOpen) await client.quit();
    },
  };
}

module.exports = { createCache };
