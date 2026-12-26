# Разработка Better Judge

Для локальной работы нужны [Bun](https://bun.sh/) версии из [.bun-version](../.bun-version), Node.js 24 и Docker Compose. Команды ниже запускай из корня репозитория.

## Запустить локально

```sh
bun install --frozen-lockfile
bun run tsc -b
docker compose -f docker/compose.yml up -d --wait ejudge-3-14-0
bun run --cwd apps/mock assets
bun run --cwd apps/mock dev
```

Открой [стенд с eJudge 3.14.0](http://127.0.0.1:5173/?provider=ejudge&target=3.14.0&contest_id=1). Если Vite выбрал другой порт, замени 5173 в ссылке. Войди как `bj-alice` с паролем `test-only-alice`. В контесте BJ Full перейди из «Моих посылок» по ссылке «К задачам» или открой вкладку «Задачи» и выбери A+B.

При первой сборке файлов для браузера понадобится доступ к GitHub для загрузки wasi-sdk. [Инструкция по стенду](stand.md) объясняет, как сменить версию eJudge и проверить отправку решения.

## Подключить к своему приложению

Начни с [установки пакета](integration.md). В репозитории у каждого модуля своё имя, например `@better-judge/ui`. Для установки из GitHub Packages используй один пакет и его точки входа, например `@iamnalinor/better-judge/ui`.

- [Интерфейс](ui.md) — маршруты, редактор Monaco и вход в контест.
- [Авторизация](auth.md) — менеджер паролей и восстановление сессии.
- [Запуск решений](runner.md) — файлы компиляторов, настройки браузера и ограничения.
- [Контейнеры eJudge](ejudge.md) — версии серверов, тестовые аккаунты и сценарии проверки.
- [Браузерное расширение](extension.md) — сборка, установка вручную, разрешения и проверка.
- [Выпуск расширения](extension-release.md) — отправка в Chrome Web Store и Firefox Add-ons.
- [Политика конфиденциальности](privacy.md) — какие данные отправляет и хранит расширение.

В [apps/mock](../apps/mock/src/main.tsx) можно посмотреть, как собрать приложение из этих модулей. Общая шапка и рамка страницы для него и для расширения лежат в [packages/app-shell](../packages/app-shell/src/index.ts).

## Проверить изменения

```sh
bun run lint
bun run test
bun run build
```

Для изменений в интерфейсе пройди [сценарии в Chromium, WebKit и Firefox](stand.md#проверка-в-chromium-webkit-и-firefox). Если меняешь состав пакета, [проверь собранный архив](verification.md). Порядок публикации описан в [инструкции по выпуску](releasing.md).
