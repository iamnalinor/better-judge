#!/usr/bin/python3
import re
import sys

QUERY = re.compile(rb"\?\S+")
SESSION = re.compile(rb"\b((?:EJSID|SID)=)[^\s&;]+", re.IGNORECASE)
REST_SESSION = re.compile(rb"/S[0-9a-fA-F]{16}(?=[/?\s\"'&;]|$)")

# nginx appends the Referer to request diagnostics, even with a custom access format.
for line in sys.stdin.buffer:
    line = re.sub(rb', referrer: "[^"]*"', b"", line)
    line = REST_SESSION.sub(b"/S[redacted]", line)
    line = QUERY.sub(b"?[redacted]", line)
    line = SESSION.sub(rb"\1[redacted]", line)
    sys.stdout.buffer.write(line)
    sys.stdout.buffer.flush()
