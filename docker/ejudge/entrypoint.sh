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
# Leave room for both shutdown steps within the container's 30-second stop timeout.
readonly APACHE_STOP_TIMEOUT=10
readonly EJUDGE_STOP_TIMEOUT=15

apache_pid=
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
  log "stopping"
  # Let Apache finish requests before stopping the eJudge daemons they need.
  if [[ -n "${apache_pid}" ]]; then
    kill -WINCH "${apache_pid}" 2>/dev/null || true
    local deadline=$((SECONDS + APACHE_STOP_TIMEOUT))
    while kill -0 "${apache_pid}" 2>/dev/null && ((SECONDS < deadline)); do
      sleep 0.2
    done
    if kill -0 "${apache_pid}" 2>/dev/null; then
      log "WARNING: Apache did not stop within ${APACHE_STOP_TIMEOUT}s; sending SIGKILL"
      kill -KILL "${apache_pid}" 2>/dev/null || true
    fi
    # Also stop any workers left behind by a killed or crashed parent.
    kill -KILL -- "-${apache_pid}" 2>/dev/null || true
  fi
  if timeout --kill-after=2 "${EJUDGE_STOP_TIMEOUT}" "${EJUDGE_BIN}/ejudge-control" -u ejudge -g ejudge stop; then
    log "eJudge stopped"
  else
    log "WARNING: ejudge-control stop failed or timed out"
  fi
  if [[ -n "${database_pid}" ]]; then
    kill -TERM "${database_pid}" 2>/dev/null || true
    wait "${database_pid}" || true
  fi
}

if [[ ! -f /home/judges/data/ejudge.xml ]]; then
  log "ERROR: /home/judges/data/ejudge.xml is missing. The eJudge state is baked into the image; mounting an"
  log "empty volume over /home/judges or /var/lib/ejudge removes it."
  exit 1
fi

case "${EJ_CONTEST_SELECT-no}" in
  yes|no) contest_select="${EJ_CONTEST_SELECT-no}" ;;
  *) log "ERROR: EJ_CONTEST_SELECT must be yes or no"; exit 1 ;;
esac
sed -i -E 's/(enable_contest_select=")(yes|no)"/\1'"${contest_select}"'"/' \
  /home/judges/data/ejudge.xml

# A failed startup or an early TERM must also stop the daemons that already started.
trap stop EXIT
trap 'exit 0' TERM INT

# Apache's runtime state is normally managed by systemd-tmpfiles or apache2ctl, neither of which runs here.
# Unless Apache was stopped cleanly, its pid file and CGI socket survive, and httpd then refuses to start or
# to serve CGI; the directory is recreated empty.
rm -rf /var/run/apache2
install -d -m 0755 /var/run/apache2
install -d -m 0755 -o www-data -g www-data /var/run/apache2/socks /var/lock/apache2

ejudge-seed-db &
database_pid=$!
wait_for "${SOCKETS_TIMEOUT}" "the custom-run database" mariadb-admin --socket=/run/bj-seed-db/mysql.sock ping

"${EJUDGE_BIN}/ejudge-control" -u ejudge -g ejudge start
wait_for "${SOCKETS_TIMEOUT}" "eJudge sockets" sockets_ready

# Debian keeps the httpd paths in envvars. apache2ctl would load them, but it runs httpd as a child process,
# and this script has to signal httpd itself. Give Apache its own process group for forced shutdown.
( set +u; . /etc/apache2/envvars && exec setsid apache2 -DFOREGROUND ) &
apache_pid=$!
# Use the HEALTHCHECK request to reach the contest server and record both log filters at startup.
wait_for "${HTTP_TIMEOUT}" "the HTTP endpoint and log filters" ejudge-healthcheck --startup
log "ready: eJudge serves on port 80"

# eJudge daemonizes, so Bash can wait on Apache but cannot wait directly on the workers.
while kill -0 "${apache_pid}" 2>/dev/null; do
  if ! kill -0 "${database_pid}" 2>/dev/null; then
    log "ERROR: the custom-run database exited"
    exit 1
  fi
  if ! ejudge-healthcheck --daemons-only; then
    log "ERROR: a required eJudge daemon or Apache log filter exited"
    exit 1
  fi
  sleep 1
done

status=0
wait "${apache_pid}" || status=$?
log "ERROR: Apache exited with status ${status}"
exit "$((status == 0 ? 1 : status))"
