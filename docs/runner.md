# Better Judge browser runner

`@better-judge/runner` runs C, C++ and Python samples on the device. Call it from a browser document after its body is available. The host supplies the contest language, complete stdin and the resolved time and memory limits.

## Integration

The published package exports `@iamnalinor/better-judge/runner`. Its asset CLI lives in the source workspace. From the matching Better Judge checkout, install dependencies and run the CLI in `apps/mock`. Replace the destination with an absolute path to the host’s public directory.

```sh
bun run --cwd apps/mock better-judge-runner copy-assets /path/to/host/public/bj/runner
```

Use a trusted static directory under your deployment control. Serve it over HTTPS (or localhost during development) without redirects, including for `sandbox.html`. Keep the generated HTML, manifests and compressed chunks together. The CLI stages the complete build, backs up existing output files with hard links and rolls back failed replacements. It leaves unrelated files and old hashed chunks in place. Use a filesystem that supports hard links for updates. Build before deploying and use one writer per directory. The individual replacements do not provide an atomic switch for live readers or recovery from a process crash.

Use a versioned directory or revalidate `sandbox.html`, `native.json` and `python.json` on each request. The hashed chunks can be cached long term. Serve `.gz` chunks as binary files without an HTTP `Content-Encoding: gzip` header for the stored gzip layer. The runner caps manifests at 64 KiB, individual compressed chunks and the bootstrap at 25 MiB, and all compressed chunks for one family at 64 MiB. It checks chunk hashes before streaming decompression with `DecompressionStream`. Expanded data is limited to 64 MiB per file and 128 MiB per family.

The CLI uses the lockfile's installed toolchains. The C++ runtime with exceptions comes from wasi-sdk 33 and is not kept in Git: with an empty cache the CLI downloads the official `wasi-sysroot-33.0+m.tar.gz` (124 MB), limits the download to 160 MiB, checks it against the SHA-256 published on the release page and pinned in [`bin/wasi-sdk.ts`](../packages/runner/bin/wasi-sdk.ts), and stores it under `.cache/wasi-sdk/` at the workspace root. This first build needs network access to `github.com`. Every later build reads the cache and runs offline; a damaged copy is downloaded again.

```ts
import { createRunner } from "@iamnalinor/better-judge/runner";

const runner = createRunner({ assetsBaseUrl: `${import.meta.env.BASE_URL}bj/runner/` });
const controller = new AbortController();
await runner.preload("cpp", controller.signal);
const report = await runner.run(job, controller.signal);
// On unmount, dispose the runner and release its workers and cached assets.
runner.dispose();
```

`runner.families` lists the supported toolchain families. Preloading is optional. Construction performs no requests. The first preload or run loads the selected family from `assetsBaseUrl`. The standard output checker compares whitespace-delimited tokens. Omit `expected` for ungraded input. Set it to `""` to check for empty output. Use the contract's `summarizeLocalRun` for the overall result.

The runner chooses flags from `language.toolchain`. GCC 4.4.3 maps to GNU89 or GNU++98, including the GNU C++ extension for `long long`. GCC 11–14 maps to GNU17 or GNU++17, and CPython 3.12 maps to Pyodide. The language metadata supplies a compiler and version. GNU extensions and diagnostics can differ between GCC and the browser compiler. Unknown toolchains in a supported family use the default profile and set `approximate` on both successful runs and compile errors. An optional contract `logger` receives phase names and compilation duration, without source, inputs or outputs.

Supply contest-specific options in `job.compileOptions.published` and user overrides in `job.compileOptions.manual`. Manual options take precedence. When neither is supplied, the toolchain version determines the profile. For the bundled Clang/LLVM 20 toolchain, the native runner accepts selected C/C++ standards, optimization levels and warning flags, and applies `-lm` at link time. The [runner allowlist](../packages/runner/src/compile/options.ts) defines the options applied by this integration. The last supported `-std=` sets the language standard. The runner applies compatibility warning flags in C89/C90 and C++98/C++03 modes, including their GNU variants. This applies both to the GCC 4.4.3 defaults and to an explicit standard in a newer profile.

The report records the selected source (`published` or `manual`) in `compileOptions.source` and retains its original text in `compileOptions.text`. Options outside the allowlist appear in `compileOptions.unsupported`. Clang 20 applies `-Wswitch-default`. It accepts `-Winit-self`, `-Wold-style-definition` and `-Wnested-externs` for GCC compatibility without enabling a diagnostic, and rejects `-Wno-logical-op`, `-Wold-style-declaration` and `-Wmissing-parameter-type`. All six appear as unsupported. For Python, every option token appears in `compileOptions.unsupported`.

## Isolation and CSP

`assetsBaseUrl` is part of the host’s trust boundary. Never derive it from contest data or user input. Whoever can replace the bootstrap or engine can read submissions and test input. The manifest hashes and the CSP embedded in the same deployment cannot authenticate a compromised server.

On the web, the host fetches the bootstrap, manifests and toolchain chunks with credentials omitted and redirects rejected. A separate origin must allow CORS for these files. The iframe receives the fetched HTML via `srcdoc`, avoiding a second navigation. The host gives the iframe only `sandbox="allow-scripts"` and sends bytes over a private message channel. The frame creates a dedicated blob worker in its opaque origin. Requests and replies are decoded at the boundary. The worker receives only the data needed for its current operation. Test oracles, session state and the host logger stay in the parent.

Allow the asset origin in the host's `connect-src`. The generated frame carries a meta CSP with a hash for the bootstrap script, `'wasm-unsafe-eval'`, `worker-src blob:` and `connect-src 'none'`. A web `srcdoc` frame also inherits the host CSP. If you restrict scripts, include the exact quoted `'sha256-…'` from the generated `sandbox.html` in the host's script policy on each build and allow `'wasm-unsafe-eval'` and `worker-src blob:`. Packages and sysroots are supplied locally. No CDN, COOP/COEP or shared input buffer is needed. When the frame cannot run its bootstrap or reply to the handshake, the asset loading watchdog rejects the operation. In an MV3 host, package the generated assets and declare the generated frame as a sandbox page under the extension's sandbox CSP. The runner navigates directly to this packaged page when its extension scheme and host match the embedding extension.

## Limits and differences from the server

- `run` requires `limits.memoryBytes` to be a positive safe integer. Invalid values, including zero, fail before any asset requests with a non-retryable `protocol (memoryBytes-must-be-a-positive-integer)` error.
- Asset loading and engine initialization get 120 seconds. Source compilation and linking get 60 seconds. Each test has its own wall-clock budget of three times the contest CPU limit to allow for WASM and browser scheduling. Background throttling and device speed affect these estimates. The server judge decides the final verdict.
- Clang/LLVM 20 compiles to wasm32-wasi with `-O2`, matching the default optimization level in the local eJudge 3.10.3 and 3.14.0 launchers. A fresh WASI instance supplies in-memory stdin, stdout and stderr per test. `sizeof(long)` is 4, compared with 8 bytes on Linux x86-64. The linked stack is 8 MiB like the usual Linux x86-64 default, or half of the memory limit when that is lower, always rounded down to whole 64 KiB pages and never below one page. The stack is part of the capped linear memory, so static data and the heap share the rest. A local array larger than the stack fails with `RT`, as it would with the server stack. Syscalls and threading differ from Linux. C++ exceptions are enabled: `throw`, `try`/`catch` and unwinding through destructors run in the browser, and an uncaught exception gives `RT`. The programs use the final WebAssembly exception handling, so C++ needs a browser that supports it: Chrome and Edge 137, Firefox 131, Safari 18.4 or newer. On older browsers a C++ program that uses the library fails to start, even without `try`. `setjmp`/`longjmp` does not compile, and destructors of `thread_local` objects do not run at exit. C and C++ have separate warmed workers and each retains a copy of the native assets until disposal.
- Native linear memory is capped at link time using `--max-memory`, rounded down to whole 64 KiB pages. WASI libc normally reports allocation failure through `malloc → NULL`. Linker wrappers translate failed nonempty allocations into `ML` before user code resumes: the wrapper reports the limit and traps at once, and the program cannot catch that trap. A static image too large for the cap also receives `ML`. A positive limit below 128 KiB cannot hold the startup data next to the minimum stack, so every program gets `ML` instead of a compile error.
- Pyodide 0.27.7 supplies CPython 3.12.7. Its WASM memory ceiling allows the initial 20 MiB interpreter heap plus the task limit rounded down to pages. An uncaught `MemoryError` gives `ML`. This measures interpreter linear memory approximately. The browser's JavaScript heap, compiler memory and whole-tab RSS have no per-job hard cap. The runner compiles Python once per job. Each test receives the bytecode and original UTF-8 source in a fresh interpreter. As in a script run, the code executes as `__main__` with `__file__ = "main.py"` and `sys.argv = ["main.py"]`. The virtual file `main.py` lets the script read its own source and lets tracebacks show the failing line. Starting the interpreter adds setup time before each test begins. Each test discards its interpreter, including its files, modules and JS globals.
- Both output streams have independent 64 KiB caps. Excess output gives a graded test `RT`. stderr starts with a diagnostic identifying the stream and the limit, followed by as much captured stderr as fits within 64 KiB. Tests without an oracle remain `unchecked`. stderr also includes a diagnostic for a runtime error or memory limit failure on ungraded input. A timeout, memory failure or active cancellation discards the sandbox. The next test or job creates a replacement without waiting for a busy WASM thread to exit. Concurrent calls in the same family queue. Aborting a queued call leaves the running job alone.
- `run` and `preload` reject cancellation with a DOM `AbortError`. Infrastructure failures reject with a contract `ProviderError`. Asset transport failures and HTTP 5xx are retryable `offline` errors. HTTP 401/403 give `forbidden`, and 404/410 give `notFound`. Invalid manifests, including manifests missing required files, oversized downloads and invalid compressed chunks give non-retryable `protocol` errors. A later explicit preload or run can fetch the corrected assets. Compiler diagnostics use `compileError` and program failures appear in an executed report.

## Verification

Run the workspace tests with `bun run test`. For the browser suite, build the workspace, install the pinned Playwright Chromium with `bun run playwright install chromium` from this package, then run `bun run test:browser` here. Both build the production assets and download the wasi-sdk archive when the cache is empty. The suite copies the production assets, serves them on loopback and runs the public package entry point in full Chromium through Playwright's `chromium` channel. It reports end-to-end cold and warm A+B times, including compilation time separately.

## Bundled dependencies

- browsercc is MIT-licensed. Its native assets include LLVM and a WASI sysroot, which have their own license notices. [browsercc license](https://github.com/BertalanD/browsercc/blob/main/LICENSE) · [LLVM license](https://github.com/llvm/llvm-project/blob/llvmorg-20.1.0/LICENSE.TXT) · [wasi-libc license](https://github.com/WebAssembly/wasi-libc/blob/main/LICENSE)
- The C++ headers and libraries with exceptions come from wasi-sdk 33, which builds LLVM 22.1.0: libc++, libc++abi and libunwind under Apache-2.0 with LLVM exceptions. The rest of the sysroot, including libc, stays from browsercc. [wasi-sdk license](https://github.com/WebAssembly/wasi-sdk/blob/wasi-sdk-33/LICENSE) · [LLVM license](https://github.com/llvm/llvm-project/blob/llvmorg-22.1.0/LICENSE.TXT)
- The WASI shim is available under MIT or Apache-2.0. [browser_wasi_shim](https://github.com/bjorn3/browser_wasi_shim#license)
- Pyodide is MPL-2.0 and includes CPython under the Python Software Foundation license and its bundled notices. [Pyodide 0.27.7 license](https://github.com/pyodide/pyodide/blob/0.27.7/LICENSE) · [CPython 3.12.7 license](https://github.com/python/cpython/blob/v3.12.7/LICENSE)

The asset CLI generates runtime files. The host's web or extension release must also carry the applicable third-party license notices.
