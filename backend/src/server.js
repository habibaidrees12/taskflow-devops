// Entry point: connects to PostgreSQL and Redis (with retries), then starts
// the HTTP server. Handles SIGTERM so "docker compose down" stops it cleanly.
const config = require('./config');
const { createDb } = require('./db');
const { createCache } = require('./cache');
const { createApp } = require('./app');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function retry(name, fn, attempts = 30, delayMs = 2000) {
  for (let i = 1; i <= attempts; i++) {
    try {
      await fn();
      console.log(`[startup] ${name} connected`);
      return;
    } catch (err) {
      console.log(`[startup] waiting for ${name} (${i}/${attempts}): ${err.message}`);
      await sleep(delayMs);
    }
  }
  throw new Error(`${name} not reachable after ${attempts} attempts`);
}

async function main() {
  console.log(`[startup] TaskFlow backend version ${config.appVersion}`);
  const db = createDb(config.db);
  const cache = createCache(config.redis);

  await retry('PostgreSQL', () => db.ping());
  await retry('Redis', async () => {
    await cache.connect();
    await cache.ping();
  });

  const app = createApp({ db, cache, config });
  const server = app.listen(config.port, () => {
    console.log(`[startup] API listening on port ${config.port}`);
  });

  const shutdown = (signal) => {
    console.log(`[shutdown] ${signal} received, closing...`);
    server.close(async () => {
      await Promise.allSettled([db.close(), cache.close()]);
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((err) => {
  console.error('[startup] fatal:', err.message);
  process.exit(1);
});
