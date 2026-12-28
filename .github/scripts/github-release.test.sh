#!/usr/bin/env bash
set -euo pipefail

script="$(cd "$(dirname "$0")" && pwd)/github-release.sh"
fixture="$(mktemp -d)"
trap 'rm -rf "$fixture"' EXIT
export PATH="$fixture:$PATH"
export FIXTURE="$fixture"
export GITHUB_REPOSITORY="iamnalinor/better-judge"
export FIXTURE_SHA="dddddddddddddddddddddddddddddddddddddddd"

bundle="$fixture/bundle"
mkdir -p "$bundle" "$fixture/remote-assets"
for name in \
  better-judge-0.2.0-chrome.zip \
  better-judge-0.2.0-firefox.zip \
  better-judge-0.2.0-sources.zip \
  better-judge-0.2.0.tgz \
  better-judge-0.2.0.spdx.json
do
  printf 'content-%s\n' "$name" > "$bundle/$name"
done
(cd "$bundle" && sha256sum better-judge-0.2.0-* better-judge-0.2.0.tgz better-judge-0.2.0.spdx.json | sort -k2 > SHA256SUMS)
printf '# Release v0.2.0\n' > "$fixture/notes.md"
printf 'missing' > "$fixture/state"

cat > "$fixture/git" <<'GIT_CLI'
#!/usr/bin/env bash
set -eu
[[ "$1" == ls-remote ]] || exit 1
[[ "${FAULT:-}" != network ]] || { echo offline >&2; exit 128; }
if [[ "${FAULT:-}" == annotated ]]; then
  printf '%s\trefs/tags/v0.2.0^{}\n%s\trefs/tags/v0.2.0\n' "$FIXTURE_SHA" deadbeef
elif [[ "${FAULT:-}" == conflict || ( "${FAULT:-}" == moved && -f "$FIXTURE/checked" ) ]]; then
  printf 'eeee\trefs/tags/v0.2.0\n'
elif [[ "$(cat "$FIXTURE/state")" == published && "${FAULT:-}" != no-tag ]]; then
  printf '%s\trefs/tags/v0.2.0\n' "$FIXTURE_SHA"
fi
GIT_CLI

cat > "$fixture/gh" <<'GH_CLI'
#!/usr/bin/env python3
from pathlib import Path
import json, os, sys, shutil
root = Path(os.environ["FIXTURE"])
remote = root / "remote-assets"
state = root / "state"
fault = os.getenv("FAULT")
cmd, arg, *args = sys.argv[1:]
def record(line):
    with (root / "calls").open("a") as f:
        print(line, file=f)
paths = sorted(remote.iterdir())
if cmd == "attestation":
    assert arg == "verify" and fault != "attestation"
    name = Path(args[0]).name
    if "--predicate-type" in args:
        assert args[-1] == "https://spdx.dev/Document/v2.3" and name.endswith((".zip",".tgz"))
        record("sbom " + name)
    else:
        record("provenance " + name)
    (root / "checked").touch()
elif cmd == "release":
    if arg == "create":
        assert "--draft" in args and args[args.index("--target")+1] == os.environ["FIXTURE_SHA"]
        state.write_text("draft")
    else:
        assert arg == "upload" and not (remote / Path(args[1]).name).exists()
        shutil.copy(args[1], remote)
    record(arg)
elif cmd == "api":
    route = arg.split("/releases",1)[1]
    if route.startswith("?"):
        assert args[:2] == ["--paginate","--jq"] and "@json" in args[2]
        release = dict(id=45, author="other" if fault=="foreign" else "github-actions[bot]", tag_name="v0.2.0", draft=state.read_text()=="draft",
            body="wrong" if fault=="notes" else (root/"notes.md").read_text(),
            target_commitish="main" if fault=="branch" else os.environ["FIXTURE_SHA"])
        print(json.dumps({"tag_name":"older","body":"a"*150000}))
        if state.read_text()!="missing":
            print(json.dumps(release))
    elif route.startswith("/45/assets?"):
        assert args == ["--paginate","--slurp"]
        assets = [dict(id=i+1,name=p.name,size=p.stat().st_size,state="starter" if p.name=="SHA256SUMS" and fault=="starter" and not (root/"deleted").exists() else "uploaded") for i,p in enumerate(paths)]
        print(json.dumps([assets, assets[:1] if fault=="duplicate" else []]))
    elif route.startswith("/assets/"):
        path = paths[int(route.split("/")[-1])-1]
        if not args:
            print(json.dumps(dict(id=paths.index(path)+1, name=path.name, state="starter",
                size=path.stat().st_size, uploader={"login":"github-actions[bot]"})))
        elif "DELETE" in args:
            assert path.stat().st_size == 0 and state.read_text()=="draft"
            path.unlink()
            (root/"deleted").touch()
            record("delete")
        else:
            assert "Accept: application/octet-stream" in args
            sys.stdout.buffer.write(path.read_bytes())
    else:
        assert route == "/45" and "PATCH" in args and "draft=false" in args
        state.write_text("published")
        record("publish")
else:
    raise ValueError(cmd)
GH_CLI
chmod 700 "$fixture/git" "$fixture/gh"
run() { bash "$script" 0.2.0 "$FIXTURE_SHA" "$bundle" "$fixture/notes.md" "$@"; }
reject() {
  local fault="$1" needle="$2"
  shift 2
  if FAULT="$fault" run "$@" >"$fixture/log" 2>&1; then
    echo "Expected rejection for $fault" >&2
    exit 1
  fi
  grep -Fq "$needle" "$fixture/log" || { cat "$fixture/log"; exit 1; }
}
check_calls() {
  [[ "$(grep -c '^provenance ' "$fixture/calls")" == 6 ]]
  [[ "$(grep '^sbom ' "$fixture/calls" | sort -u | wc -l)" == 4 ]]
}
run preflight
check_calls
[[ "$(cat "$fixture/state")" == missing ]]
reject attestation "Attestation verification failed" preflight
reject conflict "points to eeee" preflight
reject network offline preflight
: > "$fixture/calls"
run
check_calls
grep -Fxq publish "$fixture/calls"
: > "$fixture/calls"
FAULT=annotated run
check_calls
! grep -Eq '^(create|upload|publish|delete)$' "$fixture/calls"
reject no-tag "points to nothing"
touch "$fixture/remote-assets/extra.zip"
reject extra "Unexpected or duplicate"
rm "$fixture/remote-assets/extra.zip"
reject duplicate "Unexpected or duplicate"
printf draft > "$fixture/state"
reject foreign "draft author" preflight
reject notes "notes mismatch" preflight
reject branch "target mismatch" preflight
reject starter "state or size mismatch"
rm "$fixture/checked"
reject moved "points to eeee"
[[ "$(cat "$fixture/state")" == draft ]]
sed -i '1s/^./Z/' "$fixture/remote-assets/SHA256SUMS"
reject tampered "file mismatch" preflight
: > "$fixture/remote-assets/SHA256SUMS"
rm "$fixture/remote-assets/better-judge-0.2.0.tgz"
: > "$fixture/calls"
FAULT=starter run
[[ "$(grep -c '^upload$' "$fixture/calls")" == 2 ]]
grep -Fxq delete "$fixture/calls"
[[ "$(cat "$fixture/state")" == published ]]
echo "GitHub Release preflight, exact assets, retry and tag checks passed."
