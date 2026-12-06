#!/usr/bin/python3
import re
import sys

QUERY = re.compile(rb"\?\S+")
SESSION = re.compile(rb"\b((?:EJSID|SID)=)[^\s&;]+", re.IGNORECASE)

# Apache can redirect its own stderr into ErrorLog, including when it respawns
# this logger. Write to the container entrypoint's stderr to avoid a loop.
with open("/proc/1/fd/2", "ab") as stderr:
    for line in sys.stdin.buffer:
        line = QUERY.sub(b"?[redacted]", line)
        line = SESSION.sub(rb"\1[redacted]", line)
        stderr.write(line)
        stderr.flush()
