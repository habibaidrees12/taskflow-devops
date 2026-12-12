#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Removes old TaskFlow images so your disk does not fill up.
# Keeps ":latest" and the newest KEEP numbered build tags of each service.
# Images used by a running container are never removed (docker refuses).
# ---------------------------------------------------------------------------
set -uo pipefail
KEEP="${KEEP_IMAGES:-3}"

for svc in frontend backend database redis; do
  docker image ls "taskflow-$svc" --format '{{.Tag}}' \
    | grep -E '^[0-9]+$' \
    | sort -rn \
    | tail -n +"$((KEEP + 1))" \
    | while read -r tag; do
        docker rmi "taskflow-$svc:$tag" >/dev/null 2>&1 && echo "removed taskflow-$svc:$tag"
      done
done

# Remove dangling (untagged) layers left over from rebuilds
docker image prune -f >/dev/null 2>&1
exit 0
