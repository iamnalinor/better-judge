# Ответы для проверки

Тексты на английском вставляются в формы магазинов. Разрешения должны совпадать с [манифестом](../manifest.ts).

## Chrome Web Store: Privacy practices

**Single purpose**

> Lets participants of eJudge programming contests read problems, write and test solutions, submit them and see verdicts in one convenient interface.

**Permission justifications**

| Permission                            | Text                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `activeTab`                           | When the user clicks the extension icon, we check whether the current tab is an eJudge contest page and read the contest number from it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `scripting`                           | Runs that check in the current tab after the click, and shows an “Open in Better Judge” button on eJudge servers the user has allowed.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `storage`                             | The browser can close our popup while it shows the permission prompt. We store the address of the chosen contest in session storage so the background script can finish opening it. The request is valid for two minutes; the entry is cleared when used or read after expiry, and session storage is cleared when the browser session ends. We also keep the list of sites where the user turned off our button.                                                                                                                                                                                                                                                                                                                    |
| `declarativeContent`                  | Changes the toolbar icon on pages whose address looks like an eJudge contest. The extension gets no access to the page and does not learn its address.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `declarativeNetRequestWithHostAccess` | Sets the `Connection: close` header on the extension's own requests to the eJudge server. Without it the browser may silently repeat a POST after a dropped connection and submit a solution twice. Requests of other pages are not affected.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Host permissions                      | `https://contest.solutions/*` is the main eJudge server of our users. The extension signs in, loads problems and submits solutions there. Optional host permissions cover other eJudge servers over HTTPS (`https://*/*`; HTTP is allowed only for local loopback addresses `localhost`, `127.0.0.1`, and `[::1]`) and grant no access at install time. eJudge is self-hosted by universities and schools, so its addresses are not known in advance. Access is requested for one host at a time (scheme and hostname, covering all ports on that host) after a user click—either from the popup on a recognized eJudge page, or from the standalone extension page when reopening a bookmarked server whose permission was revoked. |

**Remote code:** No.

> All code is in the package, including the Python and C++ compilers in WebAssembly. Code written by the user runs in a sandboxed page without network access and without extension APIs.

**Data usage:** отметь _Personally identifiable information_ (логин), _Authentication information_ (пароль) и _Website content_ (условия и решения). Подтверди все три заявления о том, что данные не продаются и не используются для других целей.

## Firefox Add-ons

**Data collection:** берётся из манифеста: `authenticationInfo` и `websiteContent`.

**Source code:** Yes. Приложи архив из [`pack-sources.sh`](../scripts/pack-sources.sh).

**Notes for reviewers**

> Build instructions are in apps/extension/SOURCES.md inside the source archive.
>
> The login, password and submitted solutions are sent only over HTTPS to the eJudge server the user opens (HTTP is allowed only for local loopback addresses localhost, 127.0.0.1, and [::1]). The extension has no server of its own. Optional host permissions are requested for one host at a time (scheme and hostname, covering all ports on that host), after a user click in the popup, once the page is recognized as eJudge.
>
> bj/runner contains Pyodide (npm pyodide 0.27.7) and Clang/LLD (npm browsercc 0.1.1) compiled to WebAssembly. Both npm libraries are included unmodified. native.sysroot.tar* is assembled during the build from browsercc's sysroot plus the C++ runtime from the official wasi-sdk-33 release archive (wasi-sysroot-33.0+m.tar.gz, SHA-256 verified in packages/runner/bin/wasi-sdk.ts). They run the user's own code in a sandboxed iframe without network access. Pyodide's built-in CDN URL string cannot reach the network because bj/runner/sandbox.html enforces default-src 'none'; connect-src 'none' and packages/runner/src/engine/python.ts loads Pyodide with indexURL set to an in-memory loader.
>
> To test: open the eJudge test stand URL below, click the extension icon and allow access (or, if access is already granted, click “Открыть в Better Judge”), sign in with the test account, run a local test, and submit a solution.

К заметкам приложи адрес нашего тестового стенда eJudge (вместо учётной записи на `contest.solutions`), логин и пароль тестового аккаунта. Впиши их только в закрытую форму магазина (Notes for Reviewers в AMO, вкладка Test instructions в Chrome), не в репозиторий.
