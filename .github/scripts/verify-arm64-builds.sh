#!/usr/bin/env bash
set -euo pipefail

x64_dir="${1:?x64 directory required}"
arm64_dir="${2:?arm64 directory required}"
shift 2

if (($# == 0)); then
  echo "At least one browser target is required" >&2
  exit 1
fi

temp="$(mktemp -d)"
trap 'rm -rf -- "$temp"' EXIT

find_single_zip() {
  local dir="$1" browser="$2"
  shopt -s nullglob
  local matches=("$dir"/better-judge-*-"$browser".zip)
  shopt -u nullglob
  if ((${#matches[@]} != 1)); then
    echo "Expected exactly one $browser ZIP in $dir, found ${#matches[@]}" >&2
    exit 1
  fi
  printf '%s\n' "${matches[0]}"
}

for browser in "$@"; do
  echo "Comparing $browser builds"
  x64_zip="$(find_single_zip "$x64_dir" "$browser")"
  arm64_zip="$(find_single_zip "$arm64_dir" "$browser")"
  mkdir -p "$temp/x64/$browser" "$temp/arm64/$browser"
  unzip -q "$x64_zip" -d "$temp/x64/$browser"
  unzip -q "$arm64_zip" -d "$temp/arm64/$browser"
  diff -r "$temp/x64/$browser" "$temp/arm64/$browser"
done
