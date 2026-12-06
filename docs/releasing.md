# Releasing Better Judge

Use Node.js 24 and the repository's Bun version for release checks. `bun run verify-pack` packs the artifact and checks the installed package in Node.js.

## Prepare and publish

1. From the repository root, set the version and refresh the lockfile. Use `0.1.0-alpha.N` with the next alpha number, or an exact stable version such as `0.1.0`.

   ```sh
   bun run version 0.1.0-alpha.1
   bun install --lockfile-only --ignore-scripts
   bun run build
   bun run verify-pack
   ```

2. Commit the workspace manifests and `bun.lock` and get the release commit onto `main`. Tag that commit and push the tag. Replace the version in both commands when releasing a different version.

   ```sh
   git tag v0.1.0-alpha.1 <release-commit>
   git push origin v0.1.0-alpha.1
   ```

3. Check the Release workflow and the package on GitHub. Prereleases use the `next` dist-tag. Stable releases use `latest`. GitHub Packages initially defaults to private visibility. On the first release, set the package visibility to **Public** in its package settings.

   [GitHub Packages npm registry guide](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-npm-registry#publishing-a-package)

To run the checks without publishing, run the Release workflow manually with **dry_run** enabled. A manual publish requires selecting the matching git tag. Publishing uses the repository's `GITHUB_TOKEN` with package write access. npm's provenance upload is supported by the npm public registry. GitHub Packages uses token authentication and its npm registry has no documented support for that upload, so the workflow does not request `id-token: write` or pass `--provenance`.

[GitHub Packages workflow authentication](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-npm-registry#authenticating-in-a-github-actions-workflow) · [npm provenance](https://docs.npmjs.com/generating-provenance-statements/)

## Install in a host

Map the package scope to GitHub Packages in the host's `.npmrc`. Provide `NODE_AUTH_TOKEN` from the environment, using a classic PAT with `read:packages` or a workflow token from a repository with read access to the package. Public packages in this registry also require authentication.

```ini
@iamnalinor:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=${NODE_AUTH_TOKEN}
```

Install an exact release such as `bun add --exact @iamnalinor/better-judge@0.1.0-alpha.1`.

## Develop against a local checkout

Run `bun run build` at the Better Judge root. Then run `bun link` from `packages/better-judge` and run `bun link @iamnalinor/better-judge` in the host. Rebuild Better Judge after edits. To remove the link, run `bun unlink @iamnalinor/better-judge` in the host and reinstall the pinned version.

With Bun, another option is a local `overrides` entry in the host's root manifest. Point it to the built workspace and run `bun install`. Keep the override and its lockfile changes local.

```json
{
  "overrides": {
    "@iamnalinor/better-judge": "file:../better-judge/packages/better-judge"
  }
}
```

## Roll back a broken release

Pin the last working exact version in affected hosts, regenerate their lockfiles and redeploy. Publish a fix under a new version on the affected release line so its dist-tag advances. Keep the original version and git tag for reproducibility.

## Add a UI entry point or runner command

When an entry point lands, emit its JavaScript and declarations into the owning workspace's `dist/`, and copy any CSS, WASM and worker assets used by it into that same output. Then:

1. Map `./ui/react-router` and `./ui/monaco-preload` to their corresponding JavaScript and declaration files under `./dist/ui/`. Keep the router import in its own entry point so hosts only need the optional router peer when using it.
2. Map `./ui/source.css` to the emitted CSS under `./dist/ui/` and retain CSS side-effect metadata. Consumers can then import it as `@iamnalinor/better-judge/ui/source.css`.
3. If the runner gains a CLI, add its command name to the umbrella manifest's `bin` and point it at its emitted script under `dist/runner/`. Give the script the appropriate shebang and verify the command after installing the tarball.
4. Declare exact versions for new external runtime dependencies in the umbrella manifest. Keep React, React DOM, TanStack Query and React Router as peers. Add an installed-package check for each entry point. For browser-only exports, exercise the CSS, WASM and worker loading paths in a clean host build.
