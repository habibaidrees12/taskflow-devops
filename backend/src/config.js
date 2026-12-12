// All configuration comes from environment variables (set in docker-compose.yml).
// Defaults let the app also run outside Docker for local development.
module.exports = {
  port: parseInt(process.env.PORT || '5000', 10),
  appVersion: process.env.APP_VERSION || 'dev',
  nodeEnv: process.env.NODE_ENV || 'development',
  db: {
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT || '5432', 10),
    user: process.env.DB_USER || 'taskflow',
    password: process.env.DB_PASSWORD || 'taskflow_pass',
    database: process.env.DB_NAME || 'taskflow',
  },
  redis: {
    host: process.env.REDIS_HOST || 'localhost',
    port: parseInt(process.env.REDIS_PORT || '6379', 10),
    password: process.env.REDIS_PASSWORD || '',
  },
  cacheTtlSeconds: parseInt(process.env.CACHE_TTL_SECONDS || '30', 10),
};
