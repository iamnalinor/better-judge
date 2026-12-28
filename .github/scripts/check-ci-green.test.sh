#!/usr/bin/env bash
set -euo pipefail

temp="$(mktemp -d)"
trap 'rm -rf "$temp"' EXIT
export PATH="$temp:$PATH"
export FIXTURE_SHA="aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
export GITHUB_REPOSITORY=iamnalinor/better-judge GITHUB_REPOSITORY_ID=123
export FIXTURE_MODE="ok"

cat > "$temp/gh" <<'GITHUB_CLI'
#!/usr/bin/env bash
set -euo pipefail
[[ "$*" == *"--paginate --slurp"* ]] || exit 1
case "$2" in
  *workflows/ci.yml/runs*|*/runs/42|*/runs/43)
    event=push repo=123 branch=main result=success
    case "$FIXTURE_MODE" in
      failed-run) result=failure ;;
      wrong-branch) branch=feature ;;
      fork) repo=456 ;;
      pr) event=pull_request ;;
    esac
    run="$(printf '{"id":42,"path":".github/workflows/ci.yml","head_sha":"%s","head_branch":"%s","status":"completed","conclusion":"%s","event":"%s","head_repository":{"id":%s}}' "$FIXTURE_SHA" "$branch" "$result" "$event" "$repo")"
    if [[ "$2" == *workflows* ]]; then
      printf '[{"workflow_runs":[]},{"workflow_runs":[%s]}]' "$run"
    else
      printf '[%s]' "$run"
    fi
    ;;
  *runs/42/jobs*)
    case "$FIXTURE_MODE" in
      ok)
        echo '[{"jobs":[{"name":"lint-and-unit-tests","status":"completed","conclusion":"success"},{"name":"ejudge-e2e (v3.14.0)","status":"completed","conclusion":"success"}]}]'
        ;;
      bad-job)
        echo '[{"jobs":[{"name":"lint-and-unit-tests","status":"completed","conclusion":"success"},{"name":"extension-sources","status":"completed","conclusion":"skipped"}]}]'
        ;;
      empty-jobs)
        echo '[{"jobs":[]}]'
        ;;
    esac
    ;;
  *) exit 1 ;;
esac
GITHUB_CLI
chmod 700 "$temp/gh"

script="$(cd "$(dirname "$0")" && pwd)/check-ci-green.sh"

bash "$script" "$FIXTURE_SHA" | grep -Fq "Verified green CI run 42"

reject() {
  local mode="$1" expected="$2"
  if FIXTURE_MODE="$mode" bash "$script" "$FIXTURE_SHA" >"$temp/out" 2>"$temp/err"; then
    echo "Expected failure for mode $mode" >&2
    exit 1
  fi
  grep -Fq "$expected" "$temp/err"
}

bash "$script" "$FIXTURE_SHA" 42 | grep -Fq "Verified green CI run 42"
if bash "$script" "$FIXTURE_SHA" 43 2>/dev/null; then exit 1; fi
reject fork "No green CI run"
reject pr "No green CI run"
reject failed-run "No green CI run"
reject wrong-branch "No green CI run"
reject bad-job "non-green jobs"
reject empty-jobs "has no jobs"

if bash "$script" "not-a-sha" >"$temp/out" 2>"$temp/err"; then
  echo "Expected invalid SHA rejection" >&2
  exit 1
fi
grep -Fq "Invalid commit SHA" "$temp/err"
echo "CI green check policy: green main run accepted; failed, wrong-branch, skipped-job and invalid SHA rejected."
