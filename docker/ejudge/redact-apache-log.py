#!/usr/bin/python3
import re
import sys

QUERY = re.compile(rb"\?\S+")
SESSION = re.compile(rb"\b((?:EJSID|SID)=)[^\s&;]+", re.IGNORECASE)
REST_SESSION = re.compile(rb"/S[0-9a-fA-F]{16}(?=[/?\s\"'&;]|$)")

# Apache can redirect its own stderr into ErrorLog, including when it respawns
# this logger. Use the container entrypoint's descriptors to avoid a loop.
output_fd = 1 if sys.argv[1:] == ["--stdout"] else 2
with open(f"/proc/1/fd/{output_fd}", "ab") as output:
    for line in sys.stdin.buffer:
        line = REST_SESSION.sub(b"/S[redacted]", line)
        line = QUERY.sub(b"?[redacted]", line)
        line = SESSION.sub(rb"\1[redacted]", line)
        output.write(line)
        output.flush()
