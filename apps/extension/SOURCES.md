# Building the Firefox extension from source

This archive is the whole repository at the released commit plus one build input, `.cache/wasi-sdk/`. The commands below produce the same files as the submitted package.

## Environment

- Linux, x64 or ARM64. CI builds the package on x64 and compares it with a build from this archive on ARM64, both on Ubuntu 24.04.
- Node.js 24
- Bun 1.4.3: `npm install -g bun@1.4.3`
- About 3 GB of free disk space

All tools are open source. Dependencies come from the npm registry and are pinned in `bun.lock`.

## Commands

Run them in the root of the unpacked archive.

```sh
bun install --frozen-lockfile --ignore-scripts
bun run tsc -b
bun run --cwd apps/extension assets
bun run --cwd apps/extension build
```

The result is in `apps/extension/dist/firefox-mv3`. The same command also builds the Chrome version next to it.

## What is not our own code

Python and C++ run in the browser, in a sandboxed frame without network access. Their compilers and runtimes are in `bj/runner`, split into gzip files named by content hash.

| Files                 | Source                                                                                             |
| --------------------- | -------------------------------------------------------------------------------------------------- |
| `python.*`            | npm package `pyodide` 0.27.7                                                                       |
| `native.*`            | npm package `browsercc` 0.1.1 with Clang and LLD                                                   |
| `native.sysroot.tar*` | the sysroot of `browsercc` with the C++ library from the wasi-sdk 33 release in `.cache/wasi-sdk/` |

The wasi-sdk archive is the unchanged [release file](https://github.com/WebAssembly/wasi-sdk/releases/tag/wasi-sdk-33). The build checks its SHA-256, which is pinned in `packages/runner/bin/wasi-sdk.ts`.

We change one string in `pyodide.js`. The address of its package CDN is replaced with `https://packages.invalid/`, so the extension cannot load remote code. See `withoutPackageCdn` in `packages/runner/bin/copy-assets.ts`.
