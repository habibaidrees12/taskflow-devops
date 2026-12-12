#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Deployment verification (Jenkins stage 6).
#   1. Every service has a container that is "running" and "healthy"
#   2. Each container runs the image built by THIS pipeline run (IMAGE_TAG)
#   3. End-to-end smoke test through the frontend: page, health, full CRUD
# Exits non-zero (= failed build) if anything is wrong.
# ---------------------------------------------------------------------------
set -euo pipefail
cd "$(dirname "$0")/.."

SERVICES=(database redis backend frontend)
TIMEOUT="${VERIFY_TIMEOUT:-180}"
EXPECTED_TAG="${IMAGE_TAG:-latest}"
deadline=$((SECONDS + TIMEOUT))

fail() {
  echo "VERIFY FAILED: $*"
  exit 1
}

echo "==> [1/3] Waiting up to ${TIMEOUT}s for all containers to be healthy"
for svc in "${SERVICES[@]}"; do
  cid="$(docker compose ps -q "$svc")"
  [ -n "$cid" ] || fail "no container found for service '$svc'"

  while true; do
    state="$(docker inspect -f '{{.State.Status}}' "$cid")"
    health="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$cid")"

    if [ "$state" = "running" ] && { [ "$health" = "healthy" ] || [ "$health" = "none" ]; }; then
      printf '  OK    %-9s state=%-8s health=%s\n' "$svc" "$state" "$health"
      break
    fi
    if [ "$state" = "exited" ] || [ "$state" = "dead" ] || [ "$health" = "unhealthy" ] || [ "$SECONDS" -ge "$deadline" ]; then
      printf '  FAIL  %-9s state=%-8s health=%s\n' "$svc" "$state" "$health"
      docker compose logs --tail=40 "$svc" || true
      fail "service '$svc' is not healthy"
    fi
    sleep 3
  done
done

echo "==> [2/3] Checking each container runs the image from this build (tag: ${EXPECTED_TAG})"
for svc in "${SERVICES[@]}"; do
  image="$(docker inspect -f '{{.Config.Image}}' "$(docker compose ps -q "$svc")")"
  [ "$image" = "taskflow-${svc}:${EXPECTED_TAG}" ] || fail "'$svc' runs '$image', expected 'taskflow-${svc}:${EXPECTED_TAG}'"
  printf '  OK    %-9s %s\n' "$svc" "$image"
done

echo "==> [3/3] End-to-end smoke test (backend container -> http://frontend -> API -> DB + Redis)"
docker compose exec -T -e EXPECTED_VERSION="${APP_VERSION:-}" backend node scripts/smoke-test.js http://frontend

echo
docker compose ps
echo "==> Deployment verified: all 4 services are up and working"
