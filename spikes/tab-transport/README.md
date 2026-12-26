# Tab transport spike

Can the extension work with an unknown eJudge server through `activeTab` alone, without `optional_host_permissions`? A real click on the icon grants access to the open tab. The extension injects [a relay](extension/relay.js) there, and `app.html` sends its requests through that relay. The manifest lists no hosts.

This is an experiment for a decision, not a part of the product.

## Run it

Start [both stands](../../docs/stand.md). You need Node.js 22.18 or later, `xdotool`, `openbox` and Xvfb. The icon is clicked with the real mouse of the display, so every run needs its own display.

```sh
xvfb-run -a -s "-screen 0 1300x900x24" sh -c \
  'openbox & exec node spikes/tab-transport/run.ts firefox /path/to/firefox http://127.0.0.1:8081 requests'
```

- The first argument is `chromium` or `firefox`. Use Chromium or Chrome for Testing: branded Chrome ignores `--load-extension`.
- The harness submits solutions as `bj-alice` and accepts only a local stand. Do not run two scenarios on one stand if you count its runs.
- The report goes to standard output. It holds no passwords or sessions.

`bun run lint` checks this folder with ESLint and Biome. Its types have their own project: `bunx --no-install tsc -p spikes/tab-transport`.

| Scenario         | Question                                                                                     |
| ---------------- | -------------------------------------------------------------------------------------------- |
| `requests`       | Do sign-in, status, `get-file`, `submit-run` and `run-test-json` work? Headers, cookies, CSP |
| `lifetime`       | What does the application see after a reload, navigation, freeze, discard or worker restart? |
| `drops-…`        | How many copies of a dropped POST arrive? 20 trials for each kind of drop                    |
| `isolation`      | What can a hostile script or service worker on the judge's origin see?                       |
| `no-grant`       | What does the extension lose on a page without a click?                                      |
| `background-tab` | Does the relay answer after seven minutes in a hidden tab?                                   |

[A front server](harness/front.ts) stands between the browser and eJudge. It records what arrives, drops connections and changes pages. `past-tab` scenarios send from `app.html` itself. `…-and-host` scenarios are the control: the same code with a host permission.

## Results

Chrome for Testing 159, Firefox 162.0 and Firefox 128.0 on Linux, eJudge 3.10.3 and 3.14.0. The raw reports are in [results](results). Both stands gave the same results. Both versions of Firefox behave the same unless the table says otherwise.

| Check                                          | Chromium                                            | Firefox                                      |
| ---------------------------------------------- | --------------------------------------------------- | -------------------------------------------- |
| All five requests through the tab              | Work, bytes are exact                               | Work, bytes are exact                        |
| `Origin`, `Referer`, cookies with `omit`       | Origin of the judge, none, none                     | Origin of the judge, none, none              |
| Page CSP `default-src 'none'`                  | Does not apply                                      | Blocks the relay before anything is sent     |
| Page CSP `sandbox`                             | The request arrives, the reply is hidden            | The request arrives, the reply is hidden     |
| Reload or another page of the same site        | The relay is gone, the grant stays: inject again    | Both are gone: the user has to click         |
| Another site and back                          | Click                                               | Click                                        |
| Discarded tab                                  | No relay until the tab is loaded, then inject again | Click                                        |
| Frozen tab                                     | Requests time out                                   | Firefox does not freeze tabs                 |
| Hidden tab, one request a minute               | Answers for all seven minutes                       | Answers for all seven minutes                |
| Background script restarted                    | Nothing changes                                     | Nothing changes                              |
| Rules on requests from the tab                 | Apply                                               | **Do not apply** without a host permission   |
| Copies of a dropped POST, no rules             | 2                                                   | 10 in Firefox 162, 2 in Firefox 128          |
| Copies of a dropped POST, with rules           | 1                                                   | 10 in Firefox 162, 2 in Firefox 128          |
| Page script sees the password or the session   | No                                                  | No, but it can count requests                |
| Page service worker sees them                  | No                                                  | **Yes: password, session and source**        |
| `app.html` can reach the clicked server itself | Yes, see below                                      | No: the request arrives, the reply is hidden |

**In Chromium the relay is hardly needed.** A click also lets extension pages read replies of that server. This access survived a reload, a page of the same site, a freeze and a discard. It ended when the tab was closed or left the site. The rules against repeats do not cover these requests, so a dropped submission arrived twice. A submission through the tab arrived once.

**The handshake matters.** The relay says that it is ready before the application sends anything. The application then knows that a failed request never left the browser. After the request is sent, a lost tab looks like a lost connection.

**A page worker is visible to the relay** as `navigator.serviceWorker.controller`, so a relay could refuse to send a password. eJudge itself registers no worker.

eJudge created one run from ten copies of a submission. The exception is `drops-with-rules` in the Firefox 162 report for eJudge 3.14.0, with two runs: other scenarios were submitting for the same participant at that moment. Six repeats without them gave one run each. eJudge compares a submission only with the last one, see [lost submission receipts](../../docs/ejudge.md#lost-submission-receipts).

## Not covered

- HTTPS, HTTP/2, proxies, Windows, macOS, Android and branded Chrome.
- A tab that the browser itself froze or discarded: Chromium was frozen through DevTools, and both browsers discarded the tab through `tabs.discard`.
- Session restore after the browser restarts, and updates of the extension while a contest is open.
- How a store reviews such a manifest.
