# ADR 0001: Extension transport

- Status: Proposed
- Date: 2026-12-26
- Implementation: [`packages/transport-ext`](../../packages/transport-ext/src/index.ts)

**The rules chosen here made a dropped submission arrive exactly once in Chromium and Firefox**, measured through a local nginx 1.18.0. In Firefox this depends on the server answering `Expect: 100-continue`. nginx does. A server that ignores the header still receives up to 10 copies.

The rules need the `declarativeNetRequestWithHostAccess` permission, which is in the plan. The `privacy` permission is not requested.

## Context

The MV3 extension for Chrome and Firefox 128+ talks to eJudge directly from its page `app.html`, without a relay. The first target, `contest.solutions`, runs nginx 1.18 with HTTP/1.1 keep-alive.

Submitting a solution is not idempotent. When a server reads a whole request and drops the connection without a response, a browser may repeat the POST by itself. The page sees one `TypeError` and cannot tell how many copies arrived. `fetch` has no option to prevent this, so "the transport never retries" is not enough.

The [transport contract](../../packages/contract/src/transport.ts) already asks for a fresh connection for every POST that is not marked `isReadOnly`.

## Facts

Sources: **S** is the earlier spike in Chromium 156 and Firefox 162. **T** is the measurements made with this package in Chromium 159.0.8154.112, Firefox 162.0.2 and Firefox 128.0. Both used local HTTP/1.1 servers, over http and https.

| Behavior                                                                                        | Chromium                 | Firefox                   | Source                     |
| ----------------------------------------------------------------------------------------------- | ------------------------ | ------------------------- | -------------------------- |
| `credentials: "omit"` sends no cookies                                                          | Yes                      | Yes                       | S, T                       |
| A POST carries the extension's `Origin` and no `Referer`                                        | Yes                      | Yes                       | S; T checks `Referer` only |
| `redirect: "manual"` hides the status and location (status 0)                                   | Yes                      | Yes                       | S, T                       |
| A binary body arrives intact                                                                    | Yes                      | Yes                       | S, T                       |
| Without host permission the response is blocked, but a urlencoded POST still reaches the server | Yes                      | Yes                       | S                          |
| Without the rule, a dropped POST on a reused connection is repeated                             | Yes, up to 5 copies in T | Yes, up to 10 copies in T | S, T                       |
| With `Connection: close` alone, a dropped POST arrives exactly once                             | Yes, 320 of 320          | **No**, see below         | T                          |
| With `Expect: 100-continue` as well, through nginx 1.18.0                                       | Yes, but not needed      | Yes, 320 of 320           | T                          |
| A streaming body (`duplex: "half"`) works over HTTP/1.1                                         | No                       | Not measured              | S                          |

### eJudge

Measured by a separate session on live eJudge 3.10.3 and 3.14.0 in Docker. These requests came from Node. The checks from a browser are [below](#expect-100-continue-with-nginx-and-ejudge).

- Sign-in, status, `get-file` with `json=1`, `run-test-json` and `submit-run` work without cookies and with the `Origin` of either extension.
- `EJSID` in the body takes precedence over a different `EJSID` cookie.
- An immediate repeat of a submission gets HTTP 200 with `ERR_DUPLICATE_SUBMIT` (82), and only one run is created. On 3.14.0 the same held for 30 simultaneous pairs and for 30 repeats after a dropped connection.
- On 3.14.0 the error does not contain the `run_id` of the existing run.
- The check compares only with the participant's latest run for the problem. Submitting A, B and then A again creates a second run of A. Measured on both versions.
- With `Connection: close` the replies are the same and the server closes the connection.

**Questions to the jury have no duplicate check.** Two identical `submit-clar` requests created two questions on both versions. Ten requests created ten. Losing the replies changed nothing. This was also sent from Node.

The source code also shows that `ignore_duplicated_runs` can turn the duplicate check off. That case was not measured.

### Firefox repeats a POST despite `Connection: close`

The result depends on `network.http.happy_eyeballs_enabled`:

- Firefox 128 does not have this preference.
- In Firefox 162 the built-in value is `false`. A Mozilla rollout, `happy-eyeballs-release-rollout`, sets it to `true` for all users of the release channel from version 157. It started on 2026-09-28. A profile receives it once the browser has been online.
- In the current Firefox development source the built-in desktop value is `true`.

In this table "rule" means `Connection: close` alone. Each row is a clean profile with 20 submissions for every combination of http or https, FIN or RST, and with or without two preceding reads. That is 80 runs per scheme. The server read each POST completely and dropped the connection. Every request in the rows with the rule arrived with `Connection: close`, repeats included.

| Firefox     | Happy Eyeballs                    | Setup                                    | http: copies       | https: copies              |
| ----------- | --------------------------------- | ---------------------------------------- | ------------------ | -------------------------- |
| **162.0.2** | **On, received from the rollout** | **Rule**                                 | **10 in 80 of 80** | **10 in 80 of 80**         |
| 162.0.2     | On, received from the rollout     | No rule                                  | 10 in 80 of 80     | 10 in 80 of 80             |
| 162.0.2     | On, received from the rollout     | Rule, `networkPredictionEnabled = false` | 10 in 80 of 80     | 10 in 80 of 80             |
| 162.0.2     | Off                               | Rule                                     | 1 in 80 of 80      | 2 in 37 of 80, otherwise 1 |
| 162.0.2     | Off                               | Rule, `networkPredictionEnabled = false` | 1 in 80 of 80      | 1 in 80 of 80              |
| 128.0       | Not available                     | Rule                                     | 1 in 80 of 80      | 2 in 49 of 80, otherwise 1 |
| 128.0       | Not available                     | Rule, `networkPredictionEnabled = false` | 1 in 80 of 80      | 1 in 80 of 80              |
| 128.0       | Not available                     | No rule                                  | 1 to 3             | 1 to 3                     |

Setting the preference to `true` by hand gave the same result as the rollout. The profiles used a control port, `remote.prefs.recommended = false` so that the driver changes no preferences, and certificate exceptions for https. No other preference was changed, except Happy Eyeballs itself in the "Off" rows.

**Why it happens.** This is a reading of the Firefox source that fits the measurements. Firefox repeats an unanswered POST if its connection is marked as reused.

- With Happy Eyeballs, a helper transaction opens every connection. Finishing it marks the connection as reused before the POST is sent. Each repeat gets another such connection, until the limit of 10 attempts.
- Without Happy Eyeballs, only a connection that Firefox opened speculatively over TLS gets the mark. `networkPredictionEnabled = false` turns speculation off.

**Why earlier results differed.** The first version of this ADR reported one copy over http and up to two over https. Its test set `network.proxy.type = 0`, so Firefox had no outside network and never received the rollout. It measured the "Off" rows, which current release users do not have. The spike's later runs, with up to 10 copies in a normal profile and mostly one with Happy Eyeballs off, match this table. Its first saved result shows one copy everywhere. That fits a profile without the rollout, but the preference was not recorded there.

### `Expect: 100-continue` with nginx and eJudge

Firefox does not repeat a request after it has received any bytes in reply. `Expect: 100-continue` asks the server for an interim `100 Continue`, which is enough. Firefox does not wait for it and sends the body at once.

**Repeats.** nginx 1.18.0 ran locally, over http and over https with a self-signed certificate. It read each POST, passed it on, lost the upstream and dropped the connection. Each configuration had 20 runs for every combination of http or https, FIN or RST, a delay of 0 or 50 ms, and with or without two preceding reads. That is 160 runs per scheme. `Connection: close` was set in all of them.

| Browser                             | Without `Expect`: http | Without `Expect`: https     | With `Expect`: http and https |
| ----------------------------------- | ---------------------- | --------------------------- | ----------------------------- |
| **Firefox 162.0.2, Happy Eyeballs** | **10 in 160 of 160**   | **10 in 160 of 160**        | **1 in 320 of 320**           |
| Firefox 162.0.2, no Happy Eyeballs  | 1 in 160 of 160        | 2 in 51 of 160, otherwise 1 | 1 in 320 of 320               |
| Firefox 128.0                       | 1 in 160 of 160        | 2 in 36 of 160, otherwise 1 | 1 in 320 of 320               |
| Chromium 159                        | 1 in 160 of 160        | 1 in 160 of 160             | 1 in 320 of 320               |

The Firefox results with `Expect` were measured twice: with the header on every request, and with the final rule, which sets it on POST only. Both gave the same numbers. Happy Eyeballs was set through its preference here.

**Compatibility.** The test extension ran the real transport against eJudge 3.10.3 and 3.14.0, directly, through nginx 1.18.0 over http, and through it over https. It ran in Chromium 159 and Firefox 162, without `Expect`, with it on POST, and with it on every request. The scenario was sign-in, status, `get-file`, `submit-run`, an immediate duplicate, `run-status-json`, `run-test-json`, a GET, a 50 KB submission and two requests with 3 MB bodies.

- Statuses, content types, JSON result fields, error codes and file bytes were the same in all variants.
- Over http, every request with `Expect` got `100 Continue` first. Traffic over https was not inspected.
- There were no `417` replies and no hangs. The slowest request took 217 ms.
- One 3 MB submission was refused with `ERR_RUN_QUOTA_EXCEEDED` with and without the header. The other 3 MB request succeeded.

**Limits.**

- The server or proxy facing the browser has to answer the header. With a test server that ignores it, Firefox 162 still sent 10 copies.
- A reset can overtake the interim reply. With a Node server that reset https connections immediately, 32 of 40 runs still had repeats. With a 50 ms delay none did. nginx showed no such case, with or without a delay.
- If the network fails before `100 Continue` arrives, Firefox can still repeat the request.
- HTTP allows a server to answer `417 Expectation Failed`. The transport returns that as an ordinary status and does not send the request again.

## Options

| Option                                                                        | Result                                                                   |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Plain `fetch`                                                                 | Rejected: repeats submissions in both browsers                           |
| Streaming body, which a browser cannot replay                                 | Rejected: does not work over HTTP/1.1 in Chromium                        |
| `Connection: close` on submissions only                                       | Rejected: a submission can take a connection left by a read              |
| **`Connection: close` on every request to the judge, through a session rule** | **Chosen**: enough in Chromium, not in Firefox                           |
| **`Expect: 100-continue` on POST, through a second rule in Firefox**          | **Chosen**: one copy if the server answers it                            |
| The same header in Chromium                                                   | Not used: harmless in the measurements, but nothing to gain              |
| `networkPredictionEnabled = false`                                            | Rejected: needs `privacy` and does not help Firefox 162 with the rollout |
| A relay server                                                                | Rejected by the plan: the extension must work without one                |

## Decision

`createExtTransport({ api, extensionOrigin })` returns a `Transport` with `kind: "ext"`. For each request it does the following.

1. Checks `permissions.contains` for the host. Without permission it fails with `forbidden` and sends nothing.
2. Installs `declarativeNetRequest` session rules in one atomic update. They match one origin, requests initiated by this extension, and the `xmlhttprequest` type.
   - Every request gets `Connection: close`.
   - In Firefox, every POST also gets `Expect: 100-continue`. HTTP forbids this header on a request without a body, so a GET does not get it. Firefox is recognized by the `moz-extension:` scheme of `extensionOrigin`.
   - Parallel first requests share one installation. Rule ids are derived from the origin, so several extension pages can install rules at once.
3. Calls `fetch` once with `credentials: "omit"`, `redirect: "manual"` and `referrerPolicy: "no-referrer"`, and reads the whole body under the same timeout and signal.

**If the rules cannot be installed, reads fail too, not only submissions.** A read without them leaves an open connection. Another extension page could then install them successfully and still submit over that connection.

Failures map to the contract as follows.

| Situation                                                    | Error                                                | `code`            |
| ------------------------------------------------------------ | ---------------------------------------------------- | ----------------- |
| No host permission, or the check failed                      | `forbidden`                                          | `host_permission` |
| The rules were not installed                                 | `protocol`, retryable, nothing sent                  | `connection_rule` |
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

Over http on loopback, eJudge 3.10.3 answered in a median of about 1.5 ms with `Connection: close` and 1.3 ms with keep-alive. This says nothing about the cost of TLS.

### Manifest

- `permissions`: `declarativeNetRequestWithHostAccess`, which is in the plan. The install warnings it causes have not been checked.
- Host access for each judge, for example `https://contest.solutions/*`. Users can revoke it, so the application has to request it from a click and handle `forbidden`.
- `privacy` is not requested. It would change a setting of the whole browser and does not stop repeats for current Firefox release users.
- For judges on plain `http:`, set `content_security_policy.extension_pages` explicitly. The Firefox MV3 default contains `upgrade-insecure-requests`.
- Firefox 128 or later. In Chromium the code needs version 119 or later for `Promise.withResolvers` and 120 for `URL.canParse`.

Rule ids from 1,000,000,000 to 1,999,999,999 belong to this package. The application's own session rules must use smaller ids.

### Remaining risk in Firefox

The limits of `Expect` listed above leave cases where Firefox delivers a POST up to 10 times.

- **Submissions.** eJudge then keeps one run, because the repeats follow immediately. Two runs remain possible if the contest turns the duplicate check off, or if another submission to the same problem lands between the copies.
- **Questions to the jury.** Every copy becomes a separate question. After a network failure the client must not send the question again by itself. It should reload the list of questions and let the participant decide.

Before supporting another judge, check that its front server answers `Expect: 100-continue`.

### Next task: treat a duplicate as a possible success

When the first copy is accepted but its reply is lost, a repeat by the browser or the participant gets `ERR_DUPLICATE_SUBMIT`. The page sees only this error, although the solution was accepted. **After a dropped connection this code usually means success.**

The client should look for the run in the participant's list and show it. The error has no `run_id` on 3.14.0, so the list is the only source. The page cannot see whether the browser repeated the request, so the lookup is needed after every such error. This belongs in `packages/provider-ejudge` and is not part of this change.

## What E2E has to keep checking

`bun run --cwd packages/transport-ext test:browser` runs a small extension built on the package's `dist`. It is not part of CI yet. Arguments are the engine, the browser binary and an optional mode.

```sh
bun run --cwd packages/transport-ext test:browser chromium
bun run --cwd packages/transport-ext test:browser firefox /path/to/firefox
bun run --cwd packages/transport-ext test:browser firefox /path/to/firefox no-happy-eyeballs
```

The test sets the Happy Eyeballs preference explicitly, so its result does not depend on whether the profile has been online.

- In both browsers a dropped submission arrives exactly once, after parallel reads and as the very first request, over http and https.
- The same scenario without the rule repeats the POST. Otherwise the test proves nothing.
- Every request of the extension, including the first parallel ones in a clean profile, carries `Connection: close`. An ordinary page of the same server does not.
- In Firefox every POST of the extension carries `Expect: 100-continue`, and no GET does. In Chromium nothing does.
- Without host permission the server receives nothing.
- Cookies, `Referer`, redirects, binary bodies, timeouts and cancellation behave as described above.

The test server answers `100 Continue` and waits 50 ms before a reset, for the reason given in the limits above. Run Firefox in both modes, because they open connections differently.

## Not verified

- Anything on `contest.solutions`. Its nginx version was tested locally, but not its configuration or anything in front of it. **Whether it answers `100 Continue` is unknown.**
- Proxies, CDNs and antivirus software that intercept traffic and may drop or reject `Expect`.
- eJudge with the extension in Firefox 128. Only repeats were measured there.
- Firefox ESR 153, Beta and Nightly. The release rollout does not target them.
- Chromium with server-side field trials. Runs with `--enable-features=HappyEyeballsV3` gave one copy in 160 of 160, but it was not confirmed that the flag took effect.
- HTTP/2 and HTTP/3. HTTP/2 has no `Connection` header, so the rules cannot be assumed to help there.
- Requests through an HTTP proxy. In Firefox 162 a proxy turns Happy Eyeballs off, according to the source.
- A slow connection in Firefox that makes it open a backup connection.
- A regular tab with the judge open at the same time as the extension.
- Revoking the permission while a request is in flight, and private windows.
- Published builds installed from the stores. The tests load an unpacked extension.
