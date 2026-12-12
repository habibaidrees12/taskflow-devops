# ---------------------------------------------------------------------------
# Database: PostgreSQL 16 with the TaskFlow schema baked in.
# Any .sql file in /docker-entrypoint-initdb.d/ runs automatically the FIRST
# time the container starts with an empty data volume.
# ---------------------------------------------------------------------------
FROM postgres:16-alpine
COPY init.sql /docker-entrypoint-initdb.d/01-init.sql
# Healthy = PostgreSQL accepts connections for our database
HEALTHCHECK --interval=10s --timeout=5s --start-period=15s --retries=5 \
  CMD pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB" || exit 1
EXPOSE 5432
