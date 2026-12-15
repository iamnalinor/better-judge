#!/usr/bin/env bash
set -euo pipefail

temp="$(mktemp -d)"
trap 'rm -rf "$temp"' EXIT
export PATH="$temp:$PATH"
export FIXTURE_RELEASE=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
export FIXTURE_SIGNER=iamnalinor/better-judge/.github/workflows/publish-verified.yml
export FIXTURE_ATTESTED=true
cat > "$temp/gh" <<'GITHUB_CLI'
#!/usr/bin/env bash
if [[ "$FIXTURE_ATTESTED" != true ]]; then
  echo 'HTTP 403 https://storage.example/public-bundle?token=fixture-only' >&2
  exit 1
fi
[[ "$FIXTURE_ATTESTED" == true ]] &&
[[ "$*" == *"--repo iamnalinor/better-judge"* ]] &&
[[ "$*" == *"--signer-workflow $FIXTURE_SIGNER"* ]] &&
[[ "$*" == *"--source-ref refs/heads/main"* ]] &&
[[ "$*" == *"--source-digest $FIXTURE_RELEASE"* ]] &&
[[ "$*" == *"--signer-digest $FIXTURE_RELEASE"* ]] &&
[[ "$*" == *"--deny-self-hosted-runners"* ]]
GITHUB_CLI
chmod 700 "$temp/gh"

archive="$temp/pack.tgz"
verifier="$(dirname "$0")/verify-release-archive.sh"
printf 'packed archive' > "$archive"
integrity="sha512-$(openssl dgst -sha512 -binary "$archive" | openssl base64 -A)"
bash "$verifier" "$archive" "$integrity" "$FIXTURE_RELEASE"

reject() {
  local error="$1"
  if bash "$verifier" "$archive" "$integrity" "$FIXTURE_RELEASE" 2>"$temp/error"; then
    echo "Expected failure: $error" >&2
    exit 1
  fi
  grep -F "$error" "$temp/error"
}

FIXTURE_SIGNER=iamnalinor/better-judge/.github/workflows/other.yml reject 'attestation verification failed'
FIXTURE_ATTESTED=false reject 'attestation verification failed'
grep -F 'HTTP 403' "$temp/error"
if grep -F 'token=fixture-only' "$temp/error"; then
  echo "Diagnostic leaked an attestation download credential" >&2
  exit 1
fi
printf 'packed archivf' > "$archive"
reject 'SHA-512 mismatch'
echo "Archive policy: valid fixture accepted, foreign signer, missing attestation and changed bytes rejected."
