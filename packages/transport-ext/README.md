# `@better-judge/transport-ext`

Direct MV3 extension `Transport` (`kind: "ext"`) for sending requests from an extension page (`app.html`) straight to an eJudge server without a relay.

## Usage

```ts
import { createExtTransport } from "@better-judge/transport-ext";

const transport = createExtTransport({
  api: browser, // `chrome` or `@wxt-dev/browser` both satisfy `ExtensionApi`
  extensionOrigin: location.origin,
});
```

Requests run with `credentials: "omit"`, `redirect: "manual"`, and `referrerPolicy: "no-referrer"`, under one combined caller signal and timeout through reading the full response body. Error diagnostics remove URL queries/fragments and known request secrets (raw, percent-encoded, and form-encoded), omit raw browser errors from `cause`, and never write to `console`.

## Manifest and browser requirements

- **`permissions`**: `declarativeNetRequestWithHostAccess` (required to modify request headers on permitted hosts).
- **Host access**: host permission for each judge origin (checked before installing rules and re-checked right before `fetch` after a rule install; browser APIs are not atomic, so cancelling in-flight requests on `permissions.onRemoved` belongs to the host app).
- **`privacy` is not requested**: it changes a browser-wide setting and does not stop POST repeats in current Firefox release profiles with Happy Eyeballs enabled.
- **Plain HTTP**: refused with `protocol / insecure_url` for every host except `localhost`, `127.0.0.1`, and `[::1]` (loopback HTTP stays allowed for local E2E stands). For loopback `http:` in Firefox MV3, set `content_security_policy.extension_pages` explicitly because the default policy adds `upgrade-insecure-requests`.
- **Minimum versions**: Chrome 130+ (product floor) and Firefox 128+.

## Session rules and repeat protection

Extension pages share session rules but not memory. This package reserves session rule IDs **`1_000_000_000`–`1_999_999_999`** (two consecutive IDs per origin); the application's own session rules must use smaller IDs.

- **Rule IDs**: derived from the origin via 32-bit FNV-1a with a Murmur3 avalanche finalizer into 500,000,000 slots. A 32-bit hash only makes collisions unlikely (~2×10⁻⁹ per pair of distinct origins), not impossible.
- **Chromium (HTTP/1.1)**: sets `Connection: close` on every extension `fetch` (`resourceTypes: ["xmlhttprequest"]`) to the judge origin. Reads also require the rule and fail if it cannot be installed — an unguarded read could leave a keep-alive connection open for a later submission. Extension pages must not open other anonymous connections (such as `<img crossorigin="anonymous">` or preload) to the judge origin.
- **Cost**: every request opens a new TCP connection (and TLS handshake over HTTPS).
- **Firefox (HTTP/1.1)**: Happy Eyeballs can mark a new connection as reused, so Firefox also installs `Expect: 100-continue` on `POST` (`requestMethods: ["post"]`; DNR cannot check body presence, and client POSTs carry a body — RFC 9110 §10.1.1 forbids `Expect: 100-continue` without message content). Firefox stops repeating once any response bytes arrive; if the server ignores the header or drops the connection before `100 Continue`, Firefox can still deliver a dropped POST up to 10 times.
- **eJudge server behavior**: immediate duplicate `submit-run` requests against the participant's latest run for the problem return HTTP 200 with `ERR_DUPLICATE_SUBMIT` (82, without `run_id` on 3.14.0), unless `ignore_duplicated_runs` is enabled; after a dropped connection that error usually means the first copy succeeded. `submit-clar` has no server-side duplicate check.

## Error codes

| Situation                                             | `kind`           | `retryable` | `code`                         |
| ----------------------------------------------------- | ---------------- | ----------- | ------------------------------ |
| Relative URL, non-HTTP(S) scheme, or URL credentials  | `protocol`       | `false`     | `invalid_url`                  |
| Plain `http:` to a non-loopback host                  | `protocol`       | `false`     | `insecure_url`                 |
| Non-positive, non-integer, or overflowing `timeoutMs` | `protocol`       | `false`     | `invalid_timeout`              |
| Missing host permission                               | `forbidden`      | `false`     | `host_permission`              |
| `permissions.contains` threw                          | `forbidden`      | `false`     | `host_permission_check_failed` |
| `declarativeNetRequest.updateSessionRules` failed     | `protocol`       | `true`      | `connection_rule`              |
| Timeout before `fetch` (permission or rule step)      | `timeout`        | `true`      | `before_send_timeout`          |
| Hidden redirect (`opaqueredirect` / status `0`)       | `protocol`       | `false`     | `redirect`                     |
| Timeout waiting for response or reading body          | `timeout`        | `true`      | —                              |
| Network failure / truncated body                      | `offline`        | `true`      | —                              |
| Caller `AbortSignal` cancelled                        | — (`AbortError`) | —           | —                              |

## Not verified

- **HTTP/2 and HTTP/3**: not verified. RFC 9113 §8.2.2 forbids `Connection` in HTTP/2, so these session rules cannot be assumed to prevent repeats over HTTP/2.
- Live `contest.solutions` `Expect: 100-continue` behavior, HTTP proxies/MITM interception, `[::1]` match patterns in live Chromium/Firefox, private windows, and store-packaged builds.

## Browser verification

The package includes a standalone browser harness (`tests/browser.ts`, not run in CI) built against `dist`:

```sh
bun run --cwd packages/transport-ext test:browser chromium
bun run --cwd packages/transport-ext test:browser firefox /path/to/firefox
bun run --cwd packages/transport-ext test:browser firefox /path/to/firefox no-happy-eyeballs
```
