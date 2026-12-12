# ---------------------------------------------------------------------------
# Cache: Redis 7 with a custom configuration file.
# The password comes from the REDIS_PASSWORD environment variable at runtime,
# so no secret is stored inside the image.
# ---------------------------------------------------------------------------
FROM redis:7-alpine
COPY redis.conf /usr/local/etc/redis/redis.conf
EXPOSE 6379
HEALTHCHECK --interval=10s --timeout=5s --start-period=5s --retries=5 \
  CMD redis-cli -a "$REDIS_PASSWORD" --no-auth-warning ping | grep -q PONG || exit 1
CMD ["sh", "-c", "exec redis-server /usr/local/etc/redis/redis.conf --requirepass \"$REDIS_PASSWORD\""]
