# ADR 0001: Extension transport

- Status: Proposed
- Date: 2026-12-26
- Implementation: [`packages/transport-ext`](../../packages/transport-ext/src/index.ts)

**The owner has to confirm two things before this is accepted:** the new `declarativeNetRequestWithHostAccess` permission, and what to do about the [Firefox HTTPS gap](#firefox-over-https-is-not-fully-covered).

## Context

The MV3 extension for Chrome and Firefox 128+ talks to eJudge directly from its page `app.html`, without a relay. The first target, `contest.solutions`, runs nginx 1.18 with HTTP/1.1 keep-alive.

Submitting a solution is not idempotent. When a server reads a whole request and drops the connection without a response, a browser may repeat the POST by itself. The page sees one `TypeError` and cannot tell how many copies arrived. `fetch` has no option to prevent this, so "the transport never retries" is not enough.

The [transport contract](../../packages/contract/src/transport.ts) already asks for a fresh connection for every POST that is not marked `isReadOnly`.

## Facts

Sources: **S** is the earlier spike in Chromium 156 and Firefox 162. **T** is the browser test of this package in Chromium 159.0.8154.112, Firefox 162.0.2 and Firefox 128.0. Both used local HTTP/1.1 servers, over http and https.

| Behavior                                                                                        | Chromium                 | Firefox                                | Source                     |
| ----------------------------------------------------------------------------------------------- | ------------------------ | -------------------------------------- | -------------------------- |
| `credentials: "omit"` sends no cookies                                                          | Yes                      | Yes                                    | S, T                       |
| A POST carries the extension's `Origin` and no `Referer`                                        | Yes                      | Yes                                    | S; T checks `Referer` only |
| `redirect: "manual"` hides the status and location (status 0)                                   | Yes                      | Yes                                    | S, T                       |
| A binary body arrives intact                                                                    | Yes                      | Yes                                    | S, T                       |
| Without host permission the response is blocked, but a urlencoded POST still reaches the server | Yes                      | Yes                                    | S                          |
| Without the rule, a POST on a reused connection is repeated after a drop                        | Yes, up to 5 copies in T | Yes, up to 5 copies in T, 10 once in S | S, T                       |
| With the rule, exactly one POST over http                                                       | Yes                      | Yes                                    | S, T                       |
| With the rule, exactly one POST over https                                                      | Yes, 40 of 40            | **No**, 2 copies in 28 of 80           | T                          |
| A streaming body (`duplex: "half"`) works over HTTP/1.1                                         | No                       | Not measured                           | S                          |

The spike saw exactly one POST in all its variants, including Firefox over https. Repeated runs show that this was a small sample.

From the source code of eJudge 3.10.3 and 3.14.0, not confirmed on a live server here:

- `Origin` and `Referer` are not read.
- With `json=1`, `EJSID` in the body takes precedence over the cookie.
- A repeated submission is rejected with `ERR_DUPLICATE_SUBMIT`, unless `ignore_duplicated_runs` is turned off.

### Firefox over https is not fully covered

Firefox opens a TLS connection speculatively. Firefox reads the `Connection: close` header into the request's connection settings before extension rules run, so the rule does not stop the speculation. Completing the handshake marks the connection as reused, although no request has used it. If the server then drops the POST, Firefox applies its stale-connection logic and sends the POST again on a new connection.

The logic is in `nsHttpChannel::SpeculativeConnect`, `nsHttpConnection::CloseTransaction` and `nsHttpTransaction::Close` in esr128. An experiment with the rule in place agrees with this reading. All runs used https and a server that resets the connection 0 to 300 ms after reading the POST.

| Firefox 162.0.2 and 128.0 together                                                 | Runs with a repeated POST |
| ---------------------------------------------------------------------------------- | ------------------------- |
| Default preconnect limit (20)                                                      | 28 of 80                  |
| `network.http.speculative-parallel-limit` set to 0                                 | 0 of 80                   |
| `browser.privacy.network.networkPredictionEnabled` set to `false` by the extension | 0 of 160                  |

`cache: "force-cache"` on the POST did not remove the repeats.

## Options

| Option                                                                        | Result                                                      |
| ----------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Plain `fetch`                                                                 | Rejected: repeats submissions in both browsers              |
| Streaming body, which a browser cannot replay                                 | Rejected: does not work over HTTP/1.1 in Chromium           |
| `Connection: close` on submissions only                                       | Rejected: a submission can take a connection left by a read |
| **`Connection: close` on every request to the judge, through a session rule** | **Chosen**                                                  |
| The rule plus `networkPredictionEnabled = false` in Firefox                   | Open: closes the observed gap, needs the owner's decision   |
| A relay server                                                                | Rejected by the plan: the extension must work without one   |

## Decision

`createExtTransport({ api, extensionOrigin })` returns a `Transport` with `kind: "ext"`. For each request it does the following.

1. Checks `permissions.contains` for the host. Without permission it fails with `forbidden` and sends nothing.
2. Installs a `declarativeNetRequest` session rule that sets `Connection: close`. The rule matches one origin, requests initiated by this extension, and the `xmlhttprequest` type. Parallel first requests share one installation. The rule id is derived from the origin, so several extension pages can install rules at once.
3. Calls `fetch` once with `credentials: "omit"`, `redirect: "manual"` and `referrerPolicy: "no-referrer"`, and reads the whole body under the same timeout and signal.

**If the rule cannot be installed, reads fail too, not only submissions.** A read without the rule leaves an open connection. Another extension page could then install the rule successfully and still submit over that connection.

Failures map to the contract as follows.

| Situation                                                    | Error                                                | `code`            |
| ------------------------------------------------------------ | ---------------------------------------------------- | ----------------- |
| No host permission, or the check failed                      | `forbidden`                                          | `host_permission` |
| The rule was not installed                                   | `protocol`, retryable, nothing sent                  | `connection_rule` |
| Redirect                                                     | `protocol`                                           | `redirect`        |
| Not an absolute HTTP(S) URL, or it contains credentials      | `protocol`                                           | `invalid_url`     |
| Timeout, including before sending and while reading the body | `timeout`                                            |                   |
| Network failure                                              | `offline`, with the browser's text in `uiDiagnostic` |                   |
| Cancelled by the caller                                      | `AbortError`                                         |                   |

Error text has URL queries and credentials removed. The raw browser error is not kept in `cause`, because its text and stack can contain the URL. The transport writes no logs.

The browser API is passed in as a narrow type. `chrome` from `@types/chrome` and `browser` from `@types/firefox-webext-browser` and `@wxt-dev/browser` were all checked to satisfy it, so the package does not depend on WXT.

## Consequences

### Cost

Every request opens a new TCP connection, and over https a new TLS handshake. That adds about two round trips with TLS 1.3 and three with TLS 1.2, unless the session is resumed. It also adds handshake load on the judge. Loading several problems in parallel pays this for each request. The effect on `contest.solutions` has not been measured.

### Manifest

- `permissions`: `declarativeNetRequestWithHostAccess`. **This is a new permission and the owner has to confirm it.** The install warnings it causes have not been checked.
- Host access for each judge, for example `https://contest.solutions/*`. Users can revoke it, so the application has to request it from a click and handle `forbidden`.
- `privacy`, only if the owner chooses to close the Firefox gap that way. It changes a setting of the whole browser, slows down page loads on other sites and may show a permission warning.
- For judges on plain `http:`, set `content_security_policy.extension_pages` explicitly. The Firefox MV3 default contains `upgrade-insecure-requests`.
- Firefox 128 or later. In Chromium the code needs version 119 or later for `Promise.withResolvers` and 120 for `URL.canParse`.

Rule ids from 1,000,000,000 to 1,999,999,999 belong to this package. The application's own session rules must use smaller ids.

### Remaining risk in Firefox

If the server drops an https connection after reading a submission, Firefox can deliver it twice. According to the source code, eJudge rejects the copy as a duplicate by default. A contest with `ignore_duplicated_runs` turned off could record two runs. The provider reports `submitOutcomeUnknown` in this case, so the user is told to check the run list.

## What E2E has to keep checking

`bun run --cwd packages/transport-ext test:browser` runs a small extension built on the package's `dist`. It is not part of CI yet. Arguments are the engine, the browser binary and an optional mode.

```sh
bun run --cwd packages/transport-ext test:browser chromium
bun run --cwd packages/transport-ext test:browser firefox /path/to/firefox
bun run --cwd packages/transport-ext test:browser firefox /path/to/firefox no-prediction
```

- A dropped submission arrives exactly once, after parallel reads and as the very first request, over http and https.
- The same scenario without the rule repeats the POST. Otherwise the test proves nothing.
- Every request of the extension, including the first parallel ones in a clean profile, carries `Connection: close`. An ordinary page of the same server does not.
- Without host permission the server receives nothing.
- Cookies, `Referer`, redirects, binary bodies, timeouts and cancellation behave as described above.

In its default Firefox mode the test accepts two copies over https and prints `known gap`. With `no-prediction` it requires exactly one.

## Not verified

- Anything on `contest.solutions` or a live eJudge: sign-in, problems, submission, verdict, and the eJudge facts listed above.
- HTTP/2 and HTTP/3. HTTP/2 has no `Connection` header, so the rule cannot be assumed to help there.
- Requests through an HTTP proxy.
- A slow connection in Firefox that makes it open a backup connection. The preconnect setting may not cover this case.
- A regular tab with the judge open at the same time as the extension.
- Revoking the permission while a request is in flight, and private windows.
- Published builds installed from the stores. The tests load an unpacked extension.
