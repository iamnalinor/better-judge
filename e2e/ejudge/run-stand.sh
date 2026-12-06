#!/usr/bin/env bash
set -euo pipefail

image=${1:?Usage: EJUDGE_TAG=<tag> bash e2e/ejudge/run-stand.sh <image>}
export EJUDGE_TAG=${EJUDGE_TAG:?Set the eJudge release tag}
select_args=()
if [[ -v EJ_CONTEST_SELECT ]]; then
  select_args=(--env EJ_CONTEST_SELECT)
fi

container=$(docker run -d --memory=1g --memory-swap=1g --cpus=2 --stop-timeout=30 \
  --publish 127.0.0.1::80 "${select_args[@]}" "$image")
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

export EJUDGE_URL=http://$(docker port "$container" 80/tcp)
bun test e2e/ejudge/stand.test.ts
