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
# `<daemon>-control stop` polls /proc until the process is gone: forever, if the process ignores TERM.
readonly STOP_TIMEOUT=20

apache_pid=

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
  log "stopping"
  # Apache goes first so that no request reaches a half-stopped system.
  if [[ -n "${apache_pid}" ]] && kill -0 "${apache_pid}" 2>/dev/null; then
    kill -TERM "${apache_pid}" 2>/dev/null || true
    wait "${apache_pid}" 2>/dev/null || true
  fi
  timeout --kill-after=5 "${STOP_TIMEOUT}" "${EJUDGE_BIN}/ejudge-control" -u ejudge -g ejudge stop \
    || log "WARNING: ejudge-control stop failed or timed out"
}

# The trap is installed before anything is started: a TERM that arrives early still stops what exists.
trap 'stop; exit 0' TERM INT

if [[ ! -f /home/judges/data/ejudge.xml ]]; then
  log "ERROR: /home/judges/data/ejudge.xml is missing. The eJudge state is baked into the image; mounting an"
  log "empty volume over /home/judges or /var/lib/ejudge removes it."
  exit 1
fi

# Catch invalid test configuration before starting the userlist daemon.
ttl=${EJUDGE_SESSION_TTL_SECONDS:-}
if [[ -n "${ttl}" ]]; then
  if [[ ! "${ttl}" =~ ^[1-9][0-9]{0,4}$ ]] || ((ttl > 86400)); then
    log "ERROR: EJUDGE_SESSION_TTL_SECONDS must be an integer from 1 to 86400"
    exit 1
  fi
fi

# Apache's runtime state is normally managed by systemd-tmpfiles or apache2ctl, neither of which runs here.
# Unless Apache was stopped cleanly, its pid file and CGI socket survive, and httpd then refuses to start or
# to serve CGI; the directory is recreated empty.
rm -rf /var/run/apache2
install -d -m 0755 /var/run/apache2
install -d -m 0755 -o www-data -g www-data /var/run/apache2/socks /var/lock/apache2

"${EJUDGE_BIN}/ejudge-control" -u ejudge -g ejudge start
wait_for "${SOCKETS_TIMEOUT}" "eJudge sockets" sockets_ready

# Debian keeps the httpd paths in envvars. apache2ctl would load them, but it runs httpd as a child process,
# and this script has to signal httpd itself. The file is not written for `set -u`.
( set +u; . /etc/apache2/envvars && exec apache2 -DFOREGROUND ) &
apache_pid=$!
# The same request as the HEALTHCHECK: it reaches the contest server, not just the web server.
wait_for "${HTTP_TIMEOUT}" "the HTTP endpoint" ejudge-healthcheck
log "ready: eJudge serves on port 80"

set +e
wait "${apache_pid}"
status=$?
set -e
log "ERROR: Apache exited with status ${status}"
stop
exit "${status}"
