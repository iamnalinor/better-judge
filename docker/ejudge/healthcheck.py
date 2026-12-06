#!/usr/bin/python3
"""Check the eJudge daemons and the public contest API."""

import os
import sys

URL = "http://127.0.0.1/cgi-bin/new-client?action=contest-info-json&json=1&contest_id=1"
REQUIRED_DAEMONS = {
    b"ej-compile",
    b"ej-contests",
    b"ej-jobs",
    b"ej-super-run",
    b"ej-super-server",
    b"ej-users",
}


def check_daemons() -> bool:
    missing = REQUIRED_DAEMONS.copy()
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
                missing.discard(name)
                if not missing:
                    return True

    names = ", ".join(name.decode("ascii") for name in sorted(missing))
    print(f"unhealthy: missing eJudge daemons: {names}", file=sys.stderr)
    return False


def check_api() -> int:
    import json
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
    if sys.argv[1:] != ["--daemons-only"]:
        sys.exit(check_api())
