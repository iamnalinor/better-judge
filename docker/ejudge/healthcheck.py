#!/usr/bin/python3
"""HEALTHCHECK of the eJudge stand.

An anonymous `contest-info-json` for contest 1 must answer HTTP 200 with `ok: true`. The request passes
through the whole chain (Apache -> CGI new-client -> ej-contests -> the contest server of contest 1), so it
fails until judging is possible, not merely until the web server is up.
"""

import json
import sys
import urllib.request

URL = "http://127.0.0.1/cgi-bin/new-client?action=contest-info-json&json=1&contest_id=1"


def main() -> int:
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
    sys.exit(main())
