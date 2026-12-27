# MV3 transport spike

This spike answers how `fetch` from an extension page behaves against a judge that authenticates requests through the body. It covers the headers a browser adds, cookies, redirects, binary responses, missing host permissions and automatic replays of a dropped POST. It talks only to two local servers started by `run.mjs`, never to eJudge.

## Run it

Use Node.js 24 and have `openssl` on `PATH`. Ports 9101, 9102 and 9222 must be free.

```sh
node spikes/mv3-transport/run.mjs chromium /path/to/chromium
node spikes/mv3-transport/run.mjs firefox /path/to/firefox
```

- Use Chromium or Chrome for Testing. Branded Google Chrome no longer accepts `--load-extension`.
- Chromium refuses to start as root without `--no-sandbox`. In a container, pass a wrapper script that adds the flag.
- Firefox runs headless and installs the unpacked extension through WebDriver BiDi.

The script prints the report and overwrites `result-chromium.json` or `result-firefox.json` next to it. It exits with code 1 and keeps the old file if the browser exits, the extension does not report within 50 seconds, or the report has a `failure` field, which means that the run stopped partway.

## What it measures

| Field                              | Question                                                                                                    |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `get`, `postForm`, `postMultipart` | Which headers does the server receive, including `Origin`?                                                  |
| `cookie-http`, `cookie-https`      | Does `credentials: "omit"` keep an existing `EJSID` cookie out of the request?                              |
| `redirect`                         | What does `redirect: "manual"` expose?                                                                      |
| `binary`                           | Do all 256 byte values survive?                                                                             |
| `withoutPermission`                | Does a POST reach a host that the manifest does not list?                                                   |
| `drops`                            | How often does a request arrive when the server reads it in full and closes the connection without a reply? |
| `streaming`                        | Can a streaming body prevent a replay?                                                                      |
| `closeHeader`, `dropsWithClose`    | Does a `Connection: close` header set through `declarativeNetRequest` prevent a replay?                     |

Each drop uses HTTP or HTTPS and ends with FIN or RST. The `arrivals` array has one entry for each time the server received the request. The "not warmed" cases skip the explicit warm-up request, but the browser can still reuse a pooled connection. `requestOnSocket` shows whether it did.

## Results

The committed files come from Chromium 156 and Firefox 162.0 on Linux. The Chromium file comes from the current scripts. The Firefox file was recorded before they were split into smaller functions and before the cookie and binary checks became stricter, so its `cookie-*` fields hold the header itself. Later runs used Chrome for Testing 159 and the official Firefox 162.0 build on Linux.

These results are the same in the committed files and the later runs.

- A POST carries `Origin: chrome-extension://…` or `Origin: moz-extension://…`. A GET has no `Origin`.
- `credentials: "omit"` sends no cookie, while `include` sends the stored `EJSID`.
- A redirect appears as an `opaqueredirect` response with status 0 and no readable target.
- Binary data arrives intact.
- Without a host permission, the POST still reaches the server. Only the response is hidden from the extension.
- A streaming body fails in Chromium over HTTP/1.1. Firefox sent 23 bytes of `text/plain` instead of the 17 bytes of the form, which is the length of the string `[object ReadableStream]`. The server did not compare the body, and the run did not drop this request, so it says nothing about replays of a stream.

### Replays of a dropped request

Only the rows marked "committed file" can be checked against the repository. The other rows are observations from later runs whose reports were not kept. The script does not set the Happy Eyeballs preference.

The table shows how many times one request reached the server.

| Browser                                                             | Runs | POST | GET | POST with `Connection: close`         |
| ------------------------------------------------------------------- | ---- | ---- | --- | ------------------------------------- |
| Chromium 156, committed file                                        | 1    | 2    | 2   | 1                                     |
| Chrome for Testing 159                                              | 3    | 2    | 2   | 1                                     |
| Firefox 162.0, committed file                                       | 1    | 2    | 10  | 1                                     |
| Firefox 162.0, default profile                                      | 6    | 10   | 10  | **10**                                |
| Firefox 162.0, `network.http.happy_eyeballs_enabled` set to `false` | 4    | 2    | 10  | 1 in 29 of 32 cases, 2 in the other 3 |

**`Connection: close` does not prevent replays in Firefox.** With Happy Eyeballs enabled, Firefox sends a dropped POST up to 10 times, each on a new connection. Setting the preference to `true` explicitly gave the same counts as the default profile. The committed Firefox file matches the runs with the preference disabled, but the preference was not recorded for that run. An extension cannot rely on the user's value.

Chromium did not replay a POST with `Connection: close` in any run.

A client must therefore treat a dropped submission as possibly accepted and look for it in the list of runs. It must also expect the judge to receive the same submission several times.

## Not covered

- Branded Google Chrome, Safari, Windows, macOS and mobile browsers.
- HTTP/2, HTTP/3, proxies and connections that drop before the whole body is sent.
- A drop on a fresh connection without `Connection: close`. Every measured POST without the header started on a reused connection.
