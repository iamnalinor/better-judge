#!/bin/sh
# apt-get install that leaves no package lists behind.
#
# Why: the lists live in the layer that ran `apt-get update`, so the update, the install
# and the cleanup must share one RUN step or every image derived from it carries them.
set -eu

export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y --no-install-recommends "$@"
rm -rf /var/lib/apt/lists/*
