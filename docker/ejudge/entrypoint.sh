#!/usr/bin/env bash
# Runs eJudge and its web front-end for as long as the container lives.
#
# Must run as root: ejudge-control starts ej-compile through a setuid helper, and the sandbox helpers
# (ej-suid-*) drop privileges to ejexec from root.
set -euo pipefail

readonly EJUDGE_BIN=/opt/ejudge/bin
readonly SOCKETS=/var/lib/ejudge/sockets
# ejudge-control start returns once the daemons have daemonized, not when they accept connections.
readonly SOCKETS_TIMEOUT=30
readonly HTTP_TIMEOUT=60
# Leave room for all shutdown steps within the container's 30-second stop timeout.
readonly NGINX_STOP_TIMEOUT=8
readonly EJUDGE_STOP_TIMEOUT=15
readonly DATABASE_STOP_TIMEOUT=3

nginx_pid=
fcgi_pid=
database_pid=

log() {
  printf '[entrypoint] %s\n' "$*" >&2
}

sockets_ready() {
  [[ -S "${SOCKETS}/userlist" && -S "${SOCKETS}/super-serve" && -S "${SOCKETS}/new-server" ]]
}

# wait_for <seconds> <what> <probe...>: polls the probe until it succeeds or the time is up.
wait_for() {
  local limit=$1 what=$2 deadline=$((SECONDS + $1))
  shift 2
  until "$@" >/dev/null 2>&1; do
    if ((SECONDS >= deadline)); then
      log "ERROR: ${what} is not ready after ${limit}s"
      return 1
    fi
    sleep 0.2
  done
}

stop() {
  trap '' TERM INT
  local exit_status=$1 stop_status
  log "stopping"
  # Let nginx finish requests before stopping the eJudge daemons they need.
  if [[ -n "${nginx_pid}" ]]; then
    kill -QUIT "${nginx_pid}" 2>/dev/null || true
    local deadline=$((SECONDS + NGINX_STOP_TIMEOUT))
    while kill -0 "${nginx_pid}" 2>/dev/null && ((SECONDS < deadline)); do
      sleep 0.2
    done
    if kill -0 "${nginx_pid}" 2>/dev/null; then
      log "WARNING: nginx did not stop within ${NGINX_STOP_TIMEOUT}s; sending SIGKILL"
      kill -KILL "${nginx_pid}" 2>/dev/null || true
    fi
    # Also stop any workers left behind by a killed or crashed parent.
    kill -KILL -- "-${nginx_pid}" 2>/dev/null || true
  fi
  if [[ -n "${fcgi_pid}" ]]; then
    kill -TERM -- "-${fcgi_pid}" 2>/dev/null || true
  fi
  if timeout --kill-after=2 "${EJUDGE_STOP_TIMEOUT}" "${EJUDGE_BIN}/ejudge-control" -u ejudge -g ejudge stop; then
    log "eJudge stopped"
  else
    stop_status=$?
    log "WARNING: ejudge-control stop failed or timed out (status ${stop_status})"
    if ((exit_status == 0)); then
      exit_status=$stop_status
    fi
  fi
  if [[ -n "${database_pid}" ]]; then
    kill -TERM "${database_pid}" 2>/dev/null || true
    if timeout "${DATABASE_STOP_TIMEOUT}" tail --pid="${database_pid}" -f /dev/null -s 0.1; then
      wait "${database_pid}" || true
    else
      log "WARNING: MariaDB did not stop within ${DATABASE_STOP_TIMEOUT}s; sending SIGKILL"
      kill -KILL "${database_pid}" 2>/dev/null || true
    fi
  fi
  exit "${exit_status}"
}

if [[ ! -f /home/judges/data/ejudge.xml ]]; then
  log "ERROR: /home/judges/data/ejudge.xml is missing. Check whether a mount at /home/judges hides the image's configuration."
  exit 1
fi

case "${EJ_CONTEST_SELECT-no}" in
  yes|no) contest_select="${EJ_CONTEST_SELECT-no}" ;;
  *) log "ERROR: EJ_CONTEST_SELECT must be yes or no"; exit 1 ;;
esac
sed -i -E 's/(enable_contest_select=")(yes|no)"/\1'"${contest_select}"'"/' \
  /home/judges/data/ejudge.xml

# A failed startup or an early TERM must also stop the daemons that already started.
trap 'stop "$?"' EXIT
trap 'exit 0' TERM INT

# A killed container can leave a stale FastCGI socket on its writable layer.
install -d -m 0750 -o www-data -g www-data /run/ejudge-web
rm -f /run/ejudge-web/fcgiwrap.sock /run/nginx.pid

ejudge-seed-db &
database_pid=$!
wait_for "${SOCKETS_TIMEOUT}" "the custom-run database" mariadb-admin --socket=/run/bj-seed-db/mysql.sock ping

"${EJUDGE_BIN}/ejudge-control" -u ejudge -g ejudge start
wait_for "${SOCKETS_TIMEOUT}" "eJudge sockets" sockets_ready

# Keep the original child PIDs so a failed log filter or gateway stops the stand.
exec {access_fd}> >(exec ejudge-redact-web-log)
access_pid=$!
exec {error_fd}> >(exec ejudge-redact-web-log >&2)
error_pid=$!
setsid setpriv --reuid=www-data --regid=www-data --init-groups \
  fcgiwrap -c 4 -s unix:/run/ejudge-web/fcgiwrap.sock 2>&"${error_fd}" &
fcgi_pid=$!
setsid nginx -e stderr >&"${access_fd}" 2>&"${error_fd}" &
nginx_pid=$!
wait_for "${HTTP_TIMEOUT}" "the eJudge HTTP endpoint" ejudge-healthcheck
log "ready: eJudge serves on port 80"

# eJudge daemonizes, so also check the required processes in /proc.
while kill -0 "${nginx_pid}" 2>/dev/null; do
  if ! kill -0 "${database_pid}" 2>/dev/null; then
    log "ERROR: the custom-run database exited"
    exit 1
  fi
  for pid in "${fcgi_pid}" "${access_pid}" "${error_pid}"; do
    if ! kill -0 "${pid}" 2>/dev/null; then
      log "ERROR: fcgiwrap or a web log filter exited"
      exit 1
    fi
  done
  if ! ejudge-healthcheck --daemons-only; then
    log "ERROR: a required process exited"
    exit 1
  fi
  sleep 1
done

status=0
wait "${nginx_pid}" || status=$?
log "ERROR: nginx exited with status ${status}"
exit "$((status == 0 ? 1 : status))"
