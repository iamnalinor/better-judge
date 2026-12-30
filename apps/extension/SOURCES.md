# Building the Firefox extension from source

This archive contains only the workspace files needed to build the extension from the released commit, plus one build input, `.cache/wasi-sdk/wasi-sysroot-33.0+m.tar.gz`. The commands below produce the same files as the submitted package.

## Environment

- Linux, x64 or ARM64. CI builds the Chrome and Firefox ZIPs on x64 and compares their unpacked contents with rebuilds from this archive on ARM64, both on Ubuntu 24.04.
- Node.js 24
- Bun 1.4.3: `npm install -g bun@1.4.3`
- About 3 GB of free disk space

All tools are open source. Dependencies come from the npm registry and are pinned in `bun.lock`.

## Commands

Run them in the root of the unpacked archive.

```sh
bun install --frozen-lockfile --ignore-scripts
bun packages/runner/bin/copy-assets.ts verify-sdk
bun run tsc -b
bun run --cwd apps/extension assets
bun run --cwd apps/extension zip
```

`verify-sdk` checks the SHA-256 of `.cache/wasi-sdk/wasi-sysroot-33.0+m.tar.gz` offline before `assets` runs, so `assets` does not download anything during the build.

The Firefox package is `apps/extension/dist/better-judge-<version>-firefox.zip` (unpacked in `apps/extension/dist/firefox-mv3`). The same command also packages the Chrome version next to it.

## What is not our own code

Python and C++ run in the browser, in a sandboxed frame without network access. Their compilers and runtimes are in `bj/runner`, split into gzip files named by content hash.

| Files                 | Source                                                                                                                                   |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `python.*`            | unmodified npm package `pyodide` 0.27.7                                                                                                  |
| `native.*`            | unmodified npm package `browsercc` 0.1.1 with Clang and LLD                                                                              |
| `native.sysroot.tar*` | assembled during the build from `browsercc`'s `sysroot.tar` with the C++ runtime from `wasi-sysroot-33.0+m.tar.gz` in `.cache/wasi-sdk/` |

`wasi-sysroot-33.0+m.tar.gz` is the unchanged [wasi-sdk 33 release archive](https://github.com/WebAssembly/wasi-sdk/releases/tag/wasi-sdk-33) (source tag `wasi-sdk-33`). Its SHA-256 is pinned and checked in `packages/runner/bin/wasi-sdk.ts`. During `assets`, `packages/runner/bin/copy-assets.ts` overlays the `wasm32-wasip1/eh` C++ headers and libraries (`libc++`, `libc++abi`, `libc++experimental`, `libunwind`) from that archive onto `browsercc`'s `sysroot.tar` to produce `native.sysroot.tar*`.

`pyodide.js` and `pyodide.asm.js` are bundled unmodified from npm. Although `pyodide.js` contains its upstream CDN URL literal, no remote code can be loaded: `bj/runner/sandbox.html` enforces `default-src 'none'; connect-src 'none'`, and `packages/runner/src/engine/python.ts` loads Pyodide with `indexURL: "https://runner.invalid/"` served strictly from bundled assets in memory.
