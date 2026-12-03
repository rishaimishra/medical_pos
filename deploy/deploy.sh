#!/usr/bin/env bash
# Installed on the VPS as /usr/local/bin/medical-pos-deploy (root-owned).
# The GitHub Actions SSH key is pinned to this script via authorized_keys
# command="...",restrict - it can do nothing else.
#
# Usage:  ssh root@vps "deploy <40-char-sha> <ghcr-user>"   (registry token on stdin)
# Manual: medical-pos-deploy deploy <sha>                    (image already pulled)
set -euo pipefail

APP_DIR=/opt/medical-pos
IMAGE=ghcr.io/rishaimishra/medical_pos

if [ -n "${SSH_ORIGINAL_COMMAND:-}" ]; then
  read -r ACTION SHA REG_USER EXTRA <<<"$SSH_ORIGINAL_COMMAND"
else
  ACTION=${1:-} SHA=${2:-} REG_USER=${3:-} EXTRA=""
fi
[[ "$ACTION" == "deploy" && "$SHA" =~ ^[0-9a-f]{40}$ && -z "${EXTRA:-}" ]] || { echo "rejected command" >&2; exit 2; }
[[ -z "$REG_USER" || "$REG_USER" =~ ^[A-Za-z0-9_.\[\]-]{1,64}$ ]] || { echo "rejected user" >&2; exit 2; }

cd "$APP_DIR"
exec 9>"$APP_DIR/.deploy.lock"
flock -w 600 9 || { echo "another deploy is running" >&2; exit 3; }

echo "== [1/6] image $IMAGE:$SHA"
if ! docker image inspect "$IMAGE:$SHA" >/dev/null 2>&1; then
  DOCKER_CONFIG=$(mktemp -d); export DOCKER_CONFIG
  trap 'rm -rf "$DOCKER_CONFIG"' EXIT
  # keep the compose v2 plugin discoverable with a throwaway config dir
  docker login ghcr.io -u "$REG_USER" --password-stdin >/dev/null
  docker pull -q "$IMAGE:$SHA"
fi

dc() { IMAGE_TAG="$TAG" docker compose --project-directory "$APP_DIR" -f "$APP_DIR/docker-compose.yml" "$@"; }
PREV=$(cat "$APP_DIR/current_tag" 2>/dev/null || true)
TAG=$SHA

echo "== [2/6] database up"
dc up -d --wait db

echo "== [3/6] pre-deploy database dump"
mkdir -p "$APP_DIR/db-backups"; chmod 700 "$APP_DIR/db-backups"
DUMP="$APP_DIR/db-backups/pre-deploy-$(date +%Y%m%d-%H%M%S)-${SHA:0:7}.sql.gz"
(umask 077; dc exec -T db pg_dump -U medical_pos medical_pos | gzip > "$DUMP")
ls -1t "$APP_DIR"/db-backups/pre-deploy-*.sql.gz | tail -n +15 | xargs -r rm -f

echo "== [4/6] schema sync + idempotent seeds"
# No --accept-data-loss: a destructive schema change fails the deploy on purpose.
dc run --rm -T --no-deps app node_modules/.bin/prisma db push --skip-generate </dev/null
dc run --rm -T --no-deps app node_modules/.bin/tsx scripts/seed-super-admin.ts </dev/null
dc run --rm -T --no-deps app node_modules/.bin/tsx scripts/seed-saas-plans.ts </dev/null >/dev/null

echo "== [5/6] start app"
dc up -d --no-deps app

echo "== [6/6] health check"
PORT=$(grep -E '^APP_PORT=' .env | cut -d= -f2); PORT=${PORT:-3013}
for _ in $(seq 1 40); do
  if curl -fsS -m 5 "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1; then
    echo "$SHA" > "$APP_DIR/current_tag"
    # keep the 3 newest images of this app only
    docker images "$IMAGE" --format '{{.Tag}}' | tail -n +4 | grep -vx "$SHA" | xargs -r -I{} docker rmi "$IMAGE:{}" >/dev/null 2>&1 || true
    echo "deployed $SHA"
    exit 0
  fi
  sleep 3
done

echo "health check FAILED for $SHA" >&2
dc logs --tail 60 app >&2 || true
if [ -n "$PREV" ] && [ "$PREV" != "$SHA" ]; then
  echo "rolling back app to $PREV (database schema is NOT rolled back; dump: $DUMP)" >&2
  TAG=$PREV; dc up -d --no-deps app
fi
exit 1
