# Better Judge browser runner

`@better-judge/runner` runs C, C++ and Python samples on the device. Call it from a browser document after its body is available. The host supplies the contest language, complete stdin and the resolved time and memory limits.

## Integration

With the runner installed in the host workspace, build the static asset directory with Bun.

```sh
bun run better-judge-runner copy-assets public/bj/runner
```

Serve the directory over HTTPS (or localhost during development). Keep the generated HTML, manifests and compressed chunks together. Serve `.gz` chunks as binary files without an HTTP `Content-Encoding: gzip` header for the stored gzip layer. The runner verifies their content hashes and decompresses them with `DecompressionStream`. Every generated file fits within 25 MiB. The CLI uses the lockfile's installed toolchains and can run offline.

```ts
import { createRunner } from "@better-judge/runner";

const runner = createRunner({ assetsBaseUrl: `${import.meta.env.BASE_URL}bj/runner/` });
const controller = new AbortController();
await runner.preload("cpp", controller.signal);
const report = await runner.run(job, controller.signal);
// On unmount, dispose the runner and release its workers and cached assets.
runner.dispose();
```

`runner.families` lists the supported toolchain families. Preloading is optional. Construction performs no requests. The first preload or run loads the selected family from `assetsBaseUrl`. The standard output checker compares whitespace-delimited tokens. Omit `expected` for ungraded input. Set it to `""` to check for empty output. Use the contract's `summarizeLocalRun` for the overall result.

The runner chooses flags from `language.toolchain`. GCC 4.4.3 uses GNU89 or GNU++98, GCC 11–14 uses GNU17 or GNU++17, and CPython 3.12 maps to Pyodide. Unknown toolchains in a supported family use the default profile and set `approximate` on both successful runs and compile errors. An optional contract `logger` receives phase names and compilation duration, without source, inputs or outputs.

## Isolation and CSP

The host fetches toolchain data with credentials omitted. It gives the generated `sandbox.html` iframe only `sandbox="allow-scripts"` and sends bytes over a private message channel. The frame creates a dedicated blob worker in its opaque origin. Requests and replies are decoded at the boundary. The worker receives only the data needed for its current operation. Test oracles, session state and the host logger stay in the parent.

Allow the asset origin in the host's `connect-src` and `frame-src`. The generated frame carries its own CSP with a hash for the bootstrap script, `'wasm-unsafe-eval'`, `worker-src blob:` and `connect-src 'none'`. If the server sets CSP on the frame response, it must permit that bootstrap hash and those WebAssembly and worker directives. Packages and sysroots are supplied locally. No CDN, COOP/COEP or shared input buffer is needed. In an MV3 host, package the generated assets and declare the generated frame as a sandbox page under the extension's sandbox CSP.

## Limits and differences from the server

- Asset loading and engine initialization get 120 seconds. Source compilation and linking get 60 seconds. Each test has its own wall-clock budget of three times the contest CPU limit to allow for WASM and browser scheduling. Background throttling and device speed affect these estimates. The server judge decides the final verdict.
- Clang/LLVM 20 compiles to wasm32-wasi. A fresh WASI instance supplies in-memory stdin, stdout and stderr per test. `sizeof(long)` is 4, and the linked stack is 64 KiB, compared with typical Linux x86-64 values of 8 bytes and 8 MiB. Syscalls, threading and C++ exception support differ from Linux.
- Native linear memory is capped at link time using `--max-memory`, rounded down to whole 64 KiB pages. WASI libc normally reports allocation failure through `malloc → NULL`. Linker wrappers translate failed nonempty allocations into `ML` before user code resumes. A static image too large for the cap also receives `ML`.
- Pyodide 0.27.7 supplies CPython 3.12.7. Its WASM memory ceiling allows the initial 20 MiB interpreter heap plus the task limit rounded down to pages. An uncaught `MemoryError` gives `ML`. This measures interpreter linear memory approximately. The browser's JavaScript heap, compiler memory and whole-tab RSS have no per-job hard cap. Each executed Python test discards the entire interpreter, including its files, modules and JS globals. Subsequent tests load the compiled Python bytecode into a clean interpreter.
- Both output streams have independent 64 KiB caps. Excess output gives a graded test `RT` and retains bounded diagnostics. Tests without an oracle remain `unchecked`. A timeout, memory failure or active cancellation discards the sandbox. The next test or job creates a replacement without waiting for a busy WASM thread to exit. Concurrent calls in the same family queue. Aborting a queued call leaves the running job alone.
- `run` and `preload` reject cancellation with a DOM `AbortError`. Infrastructure failures reject with a contract `ProviderError`. An asset failure can therefore be distinguished from compiler diagnostics (`compileError`) and program failures in an executed report.

## Verification

Run the workspace tests with `bun run test`. For the browser suite, build the workspace, install the pinned Playwright Chromium with `bun run playwright install chromium` from this package, then run `bun run test:browser` here. The suite copies the production assets, serves them on loopback and runs the public package entry point in Chromium. It reports end-to-end cold and warm A+B times, including compilation time separately.
