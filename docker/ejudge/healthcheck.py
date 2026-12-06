#!/usr/bin/python3
"""Check the required processes and public registration page."""

import os
import subprocess
import sys

URL = "http://127.0.0.1/cgi-bin/new-register?locale_id=0"
REQUIRED_DAEMONS = {
    b"mariadbd",
    b"nginx",
    b"fcgiwrap",
    b"ej-compile",
    b"ej-contests",
    b"ej-jobs",
    b"ej-super-run",
    b"ej-super-server",
    b"ej-users",
}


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
                yield name


def check_daemons() -> bool:
    missing = REQUIRED_DAEMONS.copy()
    for name in live_processes():
        missing.discard(name)
        if not missing:
            return True

    names = ", ".join(name.decode("ascii") for name in sorted(missing))
    print(f"unhealthy: missing processes: {names}", file=sys.stderr)
    return False


def check_database() -> bool:
    try:
        result = subprocess.run(
            ["mariadb-admin", "--socket=/run/bj-seed-db/mysql.sock", "ping"],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=1,
        )
        if result.returncode == 0:
            return True
    except (OSError, subprocess.TimeoutExpired):
        pass
    print("unhealthy: MariaDB did not respond", file=sys.stderr)
    return False


def check_http() -> int:
    import urllib.request

    try:
        with urllib.request.urlopen(URL, timeout=3) as response:
            status = response.status
            # The English catalog title appears before the list, even when it is empty.
            header = response.read(4096)
    except OSError as error:
        print(f"unhealthy: {URL}: {error}", file=sys.stderr)
        return 1
    if status != 200 or b"<title>Contest selection</title>" not in header:
        print(f"unhealthy: {URL}: HTTP {status}, expected contest selection page", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    if not check_daemons():
        sys.exit(1)
    if sys.argv[1:] != ["--daemons-only"]:
        sys.exit(check_http() if check_database() else 1)
