#!/usr/bin/env bash
set -euo pipefail

image=${1:?Usage: EJUDGE_TAG=<tag> bash e2e/ejudge/run-stand.sh <image>}
export EJUDGE_TAG=${EJUDGE_TAG:?Set the eJudge release tag}
container=$(docker run -d --memory=1g --memory-swap=1g --cpus=2 --stop-timeout=30 \
  --publish 127.0.0.1::80 --env EJ_CONTEST_SELECT "$image")
cleanup() {
  local status=$?
  if ((status != 0)); then
    docker logs --tail 80 "$container" >&2 || true
  fi
  docker stop "$container" >/dev/null || true
  docker rm -f "$container" >/dev/null
}
trap cleanup EXIT

deadline=$((SECONDS + 120))
while true; do
  health=$(docker inspect --format '{{.State.Running}} {{.State.Health.Status}}' "$container")
  if [[ "$health" == 'true healthy' ]]; then
    break
  fi
  if [[ "$health" != 'true starting' ]] || ((SECONDS >= deadline)); then
    echo "eJudge $EJUDGE_TAG did not become healthy" >&2
    exit 1
  fi
  sleep 1
done

EJUDGE_URL=http://$(docker port "$container" 80/tcp)
export EJUDGE_URL
bun test e2e/ejudge/stand.test.ts

if [[ ${BJ_PROVIDER_LIVE:-0} == 1 || ${BJ_APP_LIVE:-0} == 1 ]]; then
  case "$EJUDGE_TAG" in
    v3.10.3) export EJ_BASE_3_10_3="$EJUDGE_URL" ;;
    v3.14.0) export EJ_BASE_3_14_0="$EJUDGE_URL" ;;
    *) echo "Unsupported live provider release: $EJUDGE_TAG" >&2; exit 1 ;;
  esac
fi

if [[ ${BJ_PROVIDER_LIVE:-0} == 1 ]]; then
  bun --cwd packages/provider-ejudge test:live
  bun e2e/ejudge/browser-smoke.ts
fi

if [[ ${BJ_APP_LIVE:-0} == 1 ]]; then
  bun run --cwd e2e test:live
fi

if [[ ${BJ_EXTENSION_LIVE:-0} == 1 ]]; then
  bun run --cwd e2e test:extension
  bun run --cwd e2e test:extension:firefox
fi
