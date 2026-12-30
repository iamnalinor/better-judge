#!/usr/bin/env bash
set -euo pipefail

sha="${1:?commit SHA required}"
repo="${GITHUB_REPOSITORY:?}"
run="${2:-}"
[[ "$sha" =~ ^[0-9a-f]{40}$ ]] || { echo "Invalid commit SHA: $sha" >&2; exit 1; }
[[ -z "$run" || "$run" =~ ^[0-9]+$ ]] || exit 1
if [[ -n "$run" ]]; then
  path="repos/$repo/actions/runs/$run"
else
  path="repos/$repo/actions/workflows/ci.yml/runs?head_sha=$sha&branch=main&event=push&per_page=100"
fi

run_id="$(gh api "$path" --paginate --slurp | node -e '
  const pages = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
  const [sha, id] = process.argv.slice(1);
  const runs = id ? pages : pages.flatMap(page => page.workflow_runs);
  const passed = runs.find(run =>
    Number.isSafeInteger(run.id) && (!id || String(run.id) === id) &&
    run.path === ".github/workflows/ci.yml" && run.event === "push" &&
    String(run.head_repository?.id) === process.env.GITHUB_REPOSITORY_ID &&
    run.head_sha === sha && run.head_branch === "main" &&
    run.status === "completed" && run.conclusion === "success");
  if (!passed) throw new Error("No green CI run found on main for " + sha);
  console.log(passed.id);
' "$sha" "$run")"

gh api "repos/$repo/actions/runs/$run_id/jobs?per_page=100" --paginate --slurp | node -e '
  const jobs = JSON.parse(require("node:fs").readFileSync(0, "utf8")).flatMap(page => page.jobs);
  const id = process.argv[1];
  if (!jobs.length) throw new Error("CI run " + id + " has no jobs");
  if (jobs.some(job => job.status !== "completed" || job.conclusion !== "success"))
    throw new Error("CI run " + id + " has non-green jobs");
  console.log("Verified green CI run " + id + " (" + jobs.length + " jobs succeeded)");
' "$run_id"
