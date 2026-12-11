# Releasing Better Judge

Use Node.js 24 and the repository's Bun version for release checks. `bun run verify-pack` installs the same tarball in a contract-only Node.js project and a TypeScript Vite/Tailwind project with Chromium. Install the browser and its system libraries with `bunx --no-install playwright install --with-deps chromium` first; CI runs the same command. Without `--with-deps` the browser downloads, but may fail to start on a machine that lacks the system libraries.

## Prepare and publish

1. From the repository root, set the version. The version command holds an exclusive checkout lock while updating manifests and refreshing `bun.lock`. A second command fails before reading the workspaces. If the update fails, the command restores the original files. After a hard kill, inspect the changes and remove the empty `.cache/version.lock` directory only once the command has stopped. Use `0.1.0-alpha.N` with the next alpha number, or an exact stable version such as `0.1.0`. Increment the prerelease number for distinct builds. npm removes build metadata such as `+build.007`, so both the version command and release workflow reject it.

   ```sh
   bun run version 0.1.0-alpha.1
   bun run build
   bun run verify-pack
   ```

2. Commit the workspace manifests and `bun.lock` and get the release commit onto `main`. Tag that commit and push the tag. Replace the version in both commands when releasing a different version.

   ```sh
   git tag v0.1.0-alpha.1 <release-commit>
   git push origin v0.1.0-alpha.1
   ```

3. Check the Release workflow and the package on GitHub. Prereleases use the `next` dist-tag. Stable releases use `latest`. Release runs share a queue. Immediately before publishing, the workflow checks the selected channel in GitHub Packages and rejects versions that do not advance it. GitHub Packages initially defaults to private visibility. On the first release, set the package visibility to **Public** in its package settings.

   [GitHub Packages npm registry guide](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-npm-registry#publishing-a-package)

To run the checks without publishing, run the Release workflow manually with **dry_run** enabled. A manual publish requires selecting the matching git tag. Publishing uses the repository's `GITHUB_TOKEN` with package write access. npm's provenance upload is supported by the npm public registry. GitHub Packages uses token authentication and its npm registry has no documented support for that upload, so the workflow does not request `id-token: write` or pass `--provenance`.

[GitHub Packages workflow authentication](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-npm-registry#authenticating-in-a-github-actions-workflow) · [npm provenance](https://docs.npmjs.com/generating-provenance-statements/)

## Install in a host

Map the package scope to GitHub Packages in the host's `.npmrc`. Provide `NODE_AUTH_TOKEN` from the environment, using a classic PAT with `read:packages` or a workflow token from a repository with read access to the package. Public packages in this registry also require authentication.

```ini
@iamnalinor:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=${NODE_AUTH_TOKEN}
```

Install a published version with `bun add --exact "@iamnalinor/better-judge@$BETTER_JUDGE_VERSION"`, where `BETTER_JUDGE_VERSION` is the version available in GitHub Packages.

## Develop against a local checkout

From the Better Judge root, build and verify an archive. Use the tarball from `verify-pack` for installation and release. It stages a manifest with the runtime dependencies of all bundled workspaces before packing. Running `npm pack` directly in the workspace skips this step.

```sh
bun install --frozen-lockfile
bunx --no-install playwright install --with-deps chromium
bun run build
bun run verify-pack /tmp/better-judge.tgz
```

In a disposable host checkout, run `bun add --exact /tmp/better-judge.tgz` or `npm install /tmp/better-judge.tgz`. Use the same imports as for a release. To refresh after rebuilding the archive, remove the local package with `bun remove @iamnalinor/better-judge` or `npm uninstall @iamnalinor/better-judge`, then install the archive again. The local manifest and lockfile changes belong in that checkout.

## Roll back a broken release

Pin the last working exact version in affected hosts, regenerate their lockfiles and redeploy. Publish a fix under a new version on the affected release line so its dist-tag advances. Keep the original version and git tag for reproducibility.

## Add a UI entry point or runner command

When an entry point lands, emit its JavaScript and declarations into the owning workspace's `dist/`. For a browser entry, include the CSS, WASM and worker assets it uses. Map each public subpath in the umbrella manifest, declare the external runtime dependencies and exercise the new entry in the installed consumer checks. Keep React, React DOM, TanStack Query and React Router as optional peers.

If the runner gains a CLI, declare the command in `bin`, give its emitted script a shebang and run the installed command in the tarball check.

The staged package exports `./ui/monaco-preload` when the workspaces include the Monaco runtime dependency. Before [the editor loader](https://github.com/iamnalinor/better-judge/pull/11) lands, development builds omit this export and alpha packaging fails. With the loader present, `verify-pack` imports the installed entry in the Vite host and checks in Chromium that calling `preloadMonaco()` loads the editor chunk on demand.
