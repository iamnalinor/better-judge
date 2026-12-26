# Ответы для проверки

Тексты на английском вставляются в формы магазинов. Разрешения должны совпадать с [манифестом](../manifest.ts).

## Chrome Web Store: Privacy practices

**Single purpose**

> Lets participants of eJudge programming contests read problems, write and test solutions, submit them and see verdicts in one convenient interface.

**Permission justifications**

| Permission                            | Text                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `activeTab`                           | When the user clicks the extension icon, we check whether the current tab is an eJudge contest page and read the contest number from it.                                                                                                                                                                                                                                                                                                                  |
| `scripting`                           | Runs that check in the current tab after the click, and shows an “Open in Better Judge” button on eJudge servers the user has allowed.                                                                                                                                                                                                                                                                                                                    |
| `storage`                             | The browser can close our popup while it shows the permission prompt. We keep the address of the chosen contest for up to two minutes to finish opening it.                                                                                                                                                                                                                                                                                               |
| `declarativeContent`                  | Changes the toolbar icon on pages whose address looks like an eJudge contest. The extension gets no access to the page and does not learn its address.                                                                                                                                                                                                                                                                                                    |
| `declarativeNetRequestWithHostAccess` | Sets the `Connection: close` header on the extension's own requests to the eJudge server. Without it the browser may silently repeat a POST after a dropped connection and submit a solution twice. Requests of other pages are not affected.                                                                                                                                                                                                             |
| Host permissions                      | `https://contest.solutions/*` is the main eJudge server of our users. The extension signs in, loads problems and submits solutions there. `https://*/*` and `http://*/*` are optional and give no access at install time. eJudge is self-hosted by universities and schools, so its addresses are not known in advance. After the user clicks the icon on a page recognized as eJudge and presses the button, we request access to that single host only. |

**Remote code:** No.

> All code is in the package, including the Python and C++ compilers in WebAssembly. Code written by the user runs in a sandboxed page without network access and without extension APIs.

**Data usage:** отметь _Personally identifiable information_ (логин), _Authentication information_ (пароль) и _Website content_ (условия и решения). Подтверди все три заявления о том, что данные не продаются и не используются для других целей.

## Firefox Add-ons

**Data collection:** берётся из манифеста: `authenticationInfo` и `websiteContent`.

**Source code:** Yes. Приложи архив из [`pack-sources.sh`](../scripts/pack-sources.sh).

**Notes for reviewers**

> Build instructions are in apps/extension/SOURCES.md inside the source archive.
>
> The login, password and submitted solutions are sent only to the eJudge server the user opens. The extension has no server of its own. Optional host permissions are requested for one host at a time, after a click, once the page is recognized as eJudge.
>
> bj/runner contains Pyodide and Clang compiled to WebAssembly. They run the user's own code in a sandboxed iframe without network access. We replaced the CDN address in pyodide.js with an invalid one so that no remote code can be loaded. Everything else in these libraries is unchanged.
>
> To test: open an eJudge contest page, click the extension icon and allow access.

К заметкам нужен тестовый доступ: адрес контеста, логин и пароль отдельной учётной записи. Впиши их только в форму магазина, не в репозиторий. В Chrome для них есть вкладка Test instructions.
