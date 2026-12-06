#!/usr/bin/python3
"""Check the eJudge daemons, Apache log filters, and public contest API."""

import json
import os
import sys
from pathlib import Path

URL = "http://127.0.0.1/cgi-bin/new-client?action=contest-info-json&json=1&contest_id=1"
REQUIRED_DAEMONS = {
    b"ej-compile",
    b"ej-contests",
    b"ej-jobs",
    b"ej-super-run",
    b"ej-super-server",
    b"ej-users",
}
APACHE_RUN_DIR = Path("/run/apache2")
LOGGER_STATE = APACHE_RUN_DIR / "ejudge-loggers.json"
LOGGER_COMMAND = [b"/usr/bin/python3", b"/usr/local/bin/ejudge-redact-apache-log"]
LOGGER_MODES = {(): "error", (b"--stdout",): "access"}


def live_processes():
    with os.scandir("/proc") as processes:
        for process in processes:
            if not process.name.isdecimal():
                continue
            try:
                with open(f"{process.path}/stat", "rb") as stat_file:
                    stat = stat_file.read()
            except (FileNotFoundError, ProcessLookupError):
                continue  # The process exited while /proc was being scanned.
            identity, _, details = stat.rpartition(b") ")
            name = identity.partition(b" (")[2]
            if details[:1] not in {b"Z", b"X", b"x"}:
                yield process, name, details


def check_daemons() -> bool:
    missing = REQUIRED_DAEMONS.copy()
    for _, name, _ in live_processes():
        missing.discard(name)
        if not missing:
            return True

    names = ", ".join(name.decode("ascii") for name in sorted(missing))
    print(f"unhealthy: missing eJudge daemons: {names}", file=sys.stderr)
    return False


def check_loggers(*, record: bool = False) -> bool:
    try:
        apache_pid = (APACHE_RUN_DIR / "apache2.pid").read_bytes().strip()
        expected = {} if record else json.loads(LOGGER_STATE.read_text(encoding="ascii"))
    except FileNotFoundError:
        print("unhealthy: Apache log filters have not been recorded", file=sys.stderr)
        return False

    running = {}
    for process, _, details in live_processes():
        fields = details.split()
        if fields[1] != apache_pid:
            continue
        try:
            command = Path(process.path, "cmdline").read_bytes().rstrip(b"\0").split(b"\0")
        except (FileNotFoundError, ProcessLookupError):
            continue
        if command[:2] == LOGGER_COMMAND:
            mode = LOGGER_MODES.get(tuple(command[2:]))
            if mode is not None:
                # The start time distinguishes reused PIDs.
                running[mode] = [process.name, fields[19].decode("ascii")]

    for mode in LOGGER_MODES.values():
        if mode not in running or (not record and running[mode] != expected.get(mode)):
            print(f"unhealthy: Apache {mode} log filter exited or was replaced", file=sys.stderr)
            return False

    if record:
        # Apache can respawn a piped logger. Require the processes from startup
        # so a replacement cannot hide a crash between supervisor checks.
        pending = LOGGER_STATE.with_suffix(".tmp")
        pending.write_text(json.dumps(running), encoding="ascii")
        pending.replace(LOGGER_STATE)
    return True


def check_api() -> int:
    import urllib.request

    try:
        with urllib.request.urlopen(URL, timeout=4) as response:
            status = response.status
            payload = json.loads(response.read())
    except (OSError, ValueError) as error:
        print(f"unhealthy: {URL}: {error}", file=sys.stderr)
        return 1
    if status != 200 or not isinstance(payload, dict) or payload.get("ok") is not True:
        ok = payload.get("ok") if isinstance(payload, dict) else payload
        print(f"unhealthy: {URL}: HTTP {status}, ok={ok!r}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    if not check_daemons():
        sys.exit(1)
    if sys.argv[1:] == ["--startup"]:
        sys.exit(check_api() or not check_loggers(record=True))
    if not check_loggers():
        sys.exit(1)
    if sys.argv[1:] != ["--daemons-only"]:
        sys.exit(check_api())
