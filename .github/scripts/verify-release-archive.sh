#!/usr/bin/env bash
set -euo pipefail

archive="${1:?archive required}"
expected="${2:?expected SHA-512 SRI required}"
release="${3:?release commit required}"

[[ "$release" =~ ^[0-9a-f]{40}$ ]] || { echo "Invalid release commit" >&2; exit 1; }
[[ "$expected" =~ ^sha512-[A-Za-z0-9+/]{86}==$ ]] || { echo "Invalid expected SHA-512" >&2; exit 1; }
actual="sha512-$(openssl dgst -sha512 -binary "$archive" | openssl base64 -A)"
if [[ "$expected" != "$actual" ]]; then
  printf 'Better Judge archive SHA-512 mismatch: expected %s, received %s\n' "$expected" "$actual" >&2
  exit 1
fi

# gh errors can include the signed temporary URL used to download a public bundle.
log="$(mktemp)"
trap 'rm -f "$log"' EXIT
if gh attestation verify "$archive" \
  --repo iamnalinor/better-judge \
  --signer-workflow iamnalinor/better-judge/.github/workflows/publish-verified.yml \
  --source-ref refs/heads/main --source-digest "$release" --signer-digest "$release" \
  --deny-self-hosted-runners >"$log" 2>&1; then
  echo "Verified Better Judge archive attestation for release $release"
else
  status="$(sed -nE 's/.*HTTP ([1-5][0-9]{2})([^0-9]|$).*/HTTP \1/p' "$log" | tail -n 1)"
  if [[ -z "$status" ]]; then
    if grep -qi 'no attestations found' "$log"; then
      status="no attestations found"
    else
      status="signature or signer policy was not verified"
    fi
  fi
  echo "Better Judge archive attestation verification failed for release $release: $status" >&2
  exit 1
fi
