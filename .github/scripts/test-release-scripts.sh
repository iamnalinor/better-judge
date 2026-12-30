#!/usr/bin/env bash
set -euo pipefail

scripts_dir="$(cd "$(dirname "$0")" && pwd)"

bash "$scripts_dir/release-source.test.sh"
bash "$scripts_dir/release-archive.test.sh"
bash "$scripts_dir/release-registry.test.sh"
bash "$scripts_dir/check-ci-green.test.sh"
bash "$scripts_dir/release-sbom.test.sh"
bash "$scripts_dir/release-notes.test.sh"
bash "$scripts_dir/github-release.test.sh"
