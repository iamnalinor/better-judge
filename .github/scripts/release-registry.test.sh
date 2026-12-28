#!/usr/bin/env bash
set -euo pipefail

fixture="$(mktemp -d)"
trap 'rm -rf "$fixture"' EXIT
export PATH="$fixture:$PATH"
export FIXTURE="$fixture" PACKAGE="@fixture/better-judge" VERSION="0.1.0" REGISTRY="https://registry.invalid"
export FIXTURE_RELEASE=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
export FIXTURE_ATTESTED=true FIXTURE_VERSIONS_FAIL=false FIXTURE_TAG_FAIL=false FIXTURE_METADATA_FAIL=false FIXTURE_PACK_FAIL=true FIXTURE_NO_LATEST=false

script="$(dirname "$0")/release-registry.sh"
archive="$fixture/better-judge.tgz"
printf 'verified fixture archive' > "$archive"
export FIXTURE_INTEGRITY="sha512-$(openssl dgst -sha512 -binary "$archive" | openssl base64 -A)"

cat > "$fixture/git" <<'GIT_CLI'
#!/usr/bin/env bash
[[ "$*" == "ls-remote origin refs/heads/main" ]] || exit 1
printf '%s\trefs/heads/main\n' "${MAIN_SHA:-$FIXTURE_RELEASE}"
GIT_CLI
chmod 700 "$fixture/git"
cat > "$fixture/gh" <<'GITHUB_CLI'
#!/usr/bin/env bash
[[ "$FIXTURE_ATTESTED" == true && "$*" == *"--source-digest $FIXTURE_RELEASE"* ]]
GITHUB_CLI
cat > "$fixture/npm" <<'NPM_CLI'
#!/usr/bin/env bash
set -euo pipefail
case "${1-}:${3-}" in
  view:versions)
    [[ "$FIXTURE_VERSIONS_FAIL" == false ]] || exit 1
    if [[ "$FIXTURE_NO_LATEST" == true && "$2" == "$PACKAGE" ]]; then exit 0; fi
    if [[ -f "$FIXTURE/wrote" ]]; then printf '["0.0.7","%s"]\n' "$VERSION"; else echo '"0.0.7"'; fi
    ;;
  view:dist-tags)
    if [[ "$FIXTURE_NO_LATEST" == true && "$2" == "$PACKAGE" ]]; then exit 0; fi
    if [[ "$FIXTURE_NO_LATEST" == true ]]; then
      if [[ -f "$FIXTURE/wrote" && "$FIXTURE_TAG_FAIL" == false ]]; then
        printf '{"next":"%s"}\n' "$VERSION"
      else
        echo '{"next":"0.0.7"}'
      fi
    elif [[ -f "$FIXTURE/wrote" && "$FIXTURE_TAG_FAIL" == false ]]; then
      printf '{"latest":"0.0.7","next":"%s"}\n' "$VERSION"
    else
      echo '{"latest":"0.0.7","next":"0.0.7"}'
    fi
    ;;
  view:dist.integrity)
    [[ "$FIXTURE_METADATA_FAIL" == false ]] || { echo 'sha512-unexpected'; exit; }
    echo "$FIXTURE_INTEGRITY"
    ;;
  publish:--ignore-scripts)
    printf 'publish\n' >> "$FIXTURE/publish-calls"
    [[ ! -e "$FIXTURE/wrote" && "$4" == --tag && "$5" == next ]]
    cp "$2" "$FIXTURE/wrote"
    ;;
  pack:--ignore-scripts)
    [[ "$FIXTURE_PACK_FAIL" == false ]] || exit 1
    cp "$FIXTURE/wrote" "$8/downloaded.tgz"
    echo downloaded.tgz
    ;;
  *) exit 1 ;;
esac
NPM_CLI
chmod 700 "$fixture/gh" "$fixture/npm"

finish() {
  bash "$script" finish "$archive" "$FIXTURE_INTEGRITY" "$FIXTURE_RELEASE" "$1"
}

reject() {
  if "$@" >"$fixture/log" 2>&1; then
    echo "Expected failure: $*" >&2
    exit 1
  fi
}

FIXTURE_VERSIONS_FAIL=true reject bash "$script" status
[[ "$(bash "$script" status)" == false ]]
MAIN_SHA=advanced reject finish false
[[ ! -f "$fixture/wrote" ]]
reject finish false
[[ -f "$fixture/wrote" ]]
[[ "$(bash "$script" status)" == true ]]
export FIXTURE_PACK_FAIL=false MAIN_SHA=advanced
finish true
FIXTURE_ATTESTED=false reject finish true
FIXTURE_TAG_FAIL=true reject finish true
FIXTURE_METADATA_FAIL=true reject finish true
# Also verify packages that only have a `next` dist-tag (no `latest`), where `npm view <pkg>` prints nothing.
FIXTURE_NO_LATEST=true bash "$script" status | grep -Fx true >/dev/null
FIXTURE_NO_LATEST=true finish true
printf 'modified registry archive' > "$fixture/wrote"
reject finish true
[[ "$(cat "$fixture/publish-calls")" == publish ]]
echo "Registry readback resumed without publishing twice; failed lookup, attestation, tags, integrity and bytes were rejected."
