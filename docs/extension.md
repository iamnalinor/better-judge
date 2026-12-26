# Браузерное расширение

Расширение открывает контест eJudge в своей странице `app.html` и обращается к серверу напрямую, без промежуточного сервера. Одна кодовая база в [apps/extension](../apps/extension/wxt.config.ts) даёт сборки Manifest V3 для Chrome 120+ и Firefox 128+. Первая версия рассчитана на `contest.solutions`.

![Контест в расширении](screenshots/extension/verdict.png)

## Собрать и установить

```sh
bun install --frozen-lockfile
bun run tsc -b
bun run --cwd apps/extension assets
bun run --cwd apps/extension build
bun run --cwd apps/extension check
```

- **Chrome.** Открой `chrome://extensions`, включи режим разработчика, нажми «Загрузить распакованное расширение» и выбери `apps/extension/dist/chrome-mv3`.
- **Firefox.** Открой `about:debugging#/runtime/this-firefox`, нажми «Загрузить временное дополнение» и выбери `apps/extension/dist/firefox-mv3/manifest.json`. Firefox удалит дополнение при закрытии.

`bun run --cwd apps/extension zip` собирает архивы в `apps/extension/dist`.

Готовые сборки без локальной установки зависимостей есть в CI: открой запуск, скачай `better-judge-chrome` или `better-judge-firefox` из раздела Artifacts и распакуй. GitHub хранит их 14 дней и отдаёт только после входа в аккаунт.

## Открыть контест

На странице участника появляется баннер «Открыть в Better Judge». После установки и выдачи доступа он появляется и в уже открытых вкладках, а закрытый не возвращается в своей вкладке. То же делает кнопка в popup. Для нового сервера popup сначала просит доступ к его адресу. На странице жюри popup ведёт на страницу участника, на незнакомой странице предлагает ввести адрес.

| Доступ есть                                        | Нужен доступ                                              | Не похоже на eJudge                                         |
| -------------------------------------------------- | --------------------------------------------------------- | ----------------------------------------------------------- |
| ![Контест найден](screenshots/extension/popup.png) | ![Запрос доступа](screenshots/extension/popup-access.png) | ![Поле для адреса](screenshots/extension/popup-unknown.png) |

`app.html` принимает два параметра: `server` — полный адрес программы `new-client`, `contest` — номер контеста. Без `server` открывается `contest.solutions`. Адрес с логином, паролем, параметрами или другой программой не принимается.

После входа eJudge не показывает номер контеста на странице. Расширение запоминает номер со страницы входа в `sessionStorage` вкладки и использует его, пока совпадает название контеста. Если номер неизвестен, приложение открывается без него.

Перед входом на сервер по `http://` приложение предупреждает, что пароль уйдёт без шифрования.

## Настройки

Значок справа вверху в popup открывает список сайтов с доступом. Там можно выключить баннер на сайте и отозвать доступ. Доступ к `contest.solutions` выдан при установке, отозвать его отсюда нельзя.

![Сайты с доступом](screenshots/extension/settings.png)

## Дедлайны и штрафы HSE

На `contest.solutions` приложение берёт со страниц `/hse/` названия контестов, вариант студента, результаты группы и дедлайн с множителем штрафа. Если страницы не отвечают, условия и отправка работают без них.

![Дедлайн со штрафом](screenshots/extension/deadline.png)

## Данные

Пароль, SID и EJSID живут только в памяти `app.html`. После перезагрузки или закрытия вкладки нужно войти снова. Другим способом расширение хранит:

- тему и настройки интерфейса — в `localStorage` страницы расширения;
- сайты с выключенным баннером — в `storage.local`, до включения баннера или отзыва доступа;
- адрес контеста, для которого запрошен доступ, — в `storage.session` не дольше двух минут;
- номер и название контеста и признак закрытого баннера — в `sessionStorage` вкладки eJudge.

## Разрешения

| Разрешение                             | Зачем                                                      |
| -------------------------------------- | ---------------------------------------------------------- |
| `https://contest.solutions/*`          | Запросы к серверу и баннер                                 |
| `https://*/*`, `http://*/*` по запросу | Другие серверы eJudge, каждый с согласия пользователя      |
| `activeTab`, `scripting`               | Распознать контест на активной вкладке и показать баннер   |
| `storage`                              | Продолжить подключение, если запрос доступа закрыл popup   |
| `declarativeNetRequestWithHostAccess`  | Не дать браузеру отправить решение повторно после обрыва   |
| `declarativeContent`, только Chrome    | Отметить значок на страницах контестов без доступа к сайту |

[`check-manifest.ts`](../apps/extension/scripts/check-manifest.ts) хранит этот список отдельно от [`manifest.ts`](../apps/extension/manifest.ts), поэтому новое разрешение надо добавить в оба файла. [`check-no-remote.ts`](../apps/extension/scripts/check-no-remote.ts) ищет в сборке удалённые скрипты и адреса CDN, в том числе внутри сжатых файлов runner.

`permissions.request` вызывает только [`request-access.ts`](../apps/extension/src/permissions/request-access.ts), первым действием в обработчике клика. Иначе браузер не покажет запрос. Это проверяют ESLint и тест.

## Изоляция решений

Код участника выполняется в `bj/runner/sandbox.html` без доступа к API расширения и к сети. В Chrome страница объявлена в `sandbox` манифеста. Firefox не поддерживает этот ключ, там изоляцию даёт атрибут `sandbox="allow-scripts"` у iframe: у страницы непрозрачный origin.

Запуск C++ требует Chrome 137 или Firefox 131. Python и отправка на сервер работают и в более старых версиях.

## Проверить на стенде

Подними [оба стенда](stand.md) и собери тестовую версию. Она лежит отдельно, в `dist/e2e`, и дополнительно имеет доступ к `127.0.0.1`.

```sh
WXT_E2E=1 bun run --cwd apps/extension build
bunx --no-install playwright install chromium
cd e2e && bunx playwright test --config extension/playwright.config.ts
```

`EJUDGE_TAG=v3.14.0` оставляет один стенд. `EJUDGE_URL` задаёт его адрес, если он не из `docker/compose.yml`. `BJ_CHROMIUM` задаёт путь к другому Chromium, `BJ_SCREENSHOTS` — каталог для снимков.

Тест обрыва ставит перед eJudge прокси, который теряет ответ на `submit-run`. На сервере должна остаться одна посылка, а участник должен увидеть её вердикт.

Страницы `/hse/` отдаёт прокси [`course-site.ts`](../e2e/extension/course-site.ts) на порту 8090 с выдуманными данными. Адаптер HSE принимает этот адрес только в тестовой версии, обычная сборка с ним не проходит `check-no-remote.ts`.

В CI тесты Chromium идут на обоих стендах в задании `ejudge-e2e`.

### Firefox

Сборка Firefox из Playwright не загружает расширения, поэтому нужен обычный Firefox. Путь к нему задаёт `BJ_FIREFOX`:

```sh
WXT_E2E=1 bun run --cwd apps/extension build
cd e2e && BJ_FIREFOX=/путь/к/firefox bunx playwright test --config extension/firefox/playwright.config.ts
```

Обрыв проверяется в трёх вариантах. Если сервер отвечает `100 Continue`, Firefox отправляет решение один раз. Без этого ответа Firefox сам повторяет POST, и прокси теряет либо первый ответ, либо все. Причина описана в [`connection-rule.ts`](../packages/transport-ext/src/connection-rule.ts). Firefox 128 не повторяет POST, поэтому там тесты ждут одну копию.

Тест popup нажимает кнопки настоящей мышью: значок, «Разрешить и открыть» и ответ в системном запросе. Поэтому ему нужны окно, `xdotool` и оконный менеджер. На Linux без экрана хватит Xvfb и openbox:

```sh
cd e2e && BJ_HEADED=1 BJ_FIREFOX=/путь/к/firefox xvfb-run -a -s "-screen 0 1500x1050x24" \
  sh -c 'openbox & bunx playwright test --config extension/firefox/playwright.config.ts popup'
```

### Проверить вручную

Тесты в Chromium не нажимают кнопки в системном запросе доступа. Открой контест по адресу `http://localhost:8081/cgi-bin/new-client?contest_id=1`, для которого у тестовой версии нет права, и пройди запрос из popup.
