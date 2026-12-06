#!/bin/sh
# Pins apt to the snapshot.debian.org timestamp the base image was built from.
#
# Why: the official Debian image records that timestamp as a comment above every
# URIs line (debuerreotype, https://github.com/debuerreotype/debuerreotype/blob/master/scripts.mk)
# while pointing apt at the live mirror. Rewriting URIs to the recorded snapshot makes
# `apt-get install` resolve to the same package versions as the base layer instead of
# whatever the mirror serves today. The timestamp is read from the image itself, so it
# cannot drift from the pinned base digest.
#
# Plain http is intentional: apt authenticates Release files with the Debian archive
# keyring, and the -slim images ship without ca-certificates.
set -eu

src=/etc/apt/sources.list.d/debian.sources

awk '
  /^# http:\/\/snapshot\.debian\.org\/archive\// { ts = $2; sub(/^.*\//, "", ts); next }
  /^URIs: / {
    if (ts == "") {
      print "apt-snapshot: no snapshot timestamp found before a URIs line" > "/dev/stderr"
      exit 1
    }
    path = $2
    sub(/^https?:\/\/deb\.debian\.org\//, "", path)
    print "URIs: http://snapshot.debian.org/archive/" path "/" ts "/"
    print "Check-Valid-Until: no"
    next
  }
  { print }
' "$src" > "$src.new"
mv "$src.new" "$src"

# Why: snapshot Release files are older than apt's Valid-Until window (hence
# Check-Valid-Until above), and the snapshot service answers 429 to pipelined
# bursts (https://snapshot.debian.org/), so requests are retried and not pipelined.
cat > /etc/apt/apt.conf.d/80snapshot <<'EOF'
Acquire::Retries "5";
Acquire::http::Pipeline-Depth "0";
EOF
