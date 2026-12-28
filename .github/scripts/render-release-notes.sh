#!/usr/bin/env bash
set -euo pipefail

version="${1:?version required}"
release_sha="${2:?release SHA required}"
output_path="${3:?output path required}"

[[ "$release_sha" =~ ^[0-9a-f]{40}$ ]] || { echo "Invalid release SHA" >&2; exit 1; }

cat > "$output_path" <<EOF
# Better Judge v${version}

Релиз собран из коммита \`${release_sha}\`.

## Что нового для участника

- **Браузерное расширение для Chrome 137+ и Firefox 140+:** открывает контесты eJudge прямо на странице контеста с условием, редактором, локальным запуском C++/Python и отправкой решений.
- **Приветственная страница и три режима доступа:** при первой установке можно выбрать ручной режим, кнопку «Открыть в Better Judge» на любом сервере eJudge или автоматическое открытие (скрипты запускаются только на страницах участника eJudge).
- **Сохранение входа в eJudge:** сессия переживает перезагрузку страницы и перезапуск браузера, синхронизируется между вкладками и стирается по «Выйти» или при отзыве доступа (пароли расширение не сохраняет).
- **Вопросы жюри и объявления:** отправка вопросов с защитой от дублей и потери черновика, уведомления о новых ответах и объявлениях жюри.
- **Список контестов и условия:** короткие названия задач без лишних суффиксов, аккуратные плитки задач, дедлайны и штрафы курсов ВШЭ на \`contest.solutions\`.

## Файлы релиза

| Файл | Назначение |
| --- | --- |
| \`better-judge-${version}-chrome.zip\` | Архив расширения для Google Chrome / Chromium (Manifest V3) |
| \`better-judge-${version}-firefox.zip\` | Неподписанный архив расширения для Mozilla Firefox (Manifest V3) |
| \`better-judge-${version}-sources.zip\` | Исходный код для проверки и воспроизводимой пересборки в Firefox Add-ons |
| \`better-judge-${version}.tgz\` | Пакет библиотеки \`@iamnalinor/better-judge\` (совпадает байт в байт с GitHub Packages) |
| \`better-judge-${version}.spdx.json\` | SBOM зависимостей в формате SPDX 2.3 |
| \`SHA256SUMS\` | Контрольные суммы SHA-256 всех файлов релиза |

## Установка вручную

### Chrome / Chromium

1. Скачай \`better-judge-${version}-chrome.zip\` и распакуй его в отдельную папку.
2. Открой \`chrome://extensions\` и включи **Режим разработчика** (Developer mode).
3. Нажми **Загрузить распакованное расширение** (Load unpacked) и выбери распакованную папку.

### Firefox

Обычный Firefox **не устанавливает неподписанный ZIP насовсем** — для постоянной установки нужна подпись Firefox Add-ons (AMO). Чтобы попробовать сборку локально:

1. Скачай \`better-judge-${version}-firefox.zip\` и распакуй его.
2. Открой \`about:debugging#/runtime/this-firefox\`, нажми **Загрузить временное дополнение** и выбери \`manifest.json\`.
3. После перезапуска браузера Firefox удалит временное дополнение.

## Проверка подлинности и контрольных сумм

Проверь контрольные суммы:

\`\`\`sh
sha256sum -c SHA256SUMS
\`\`\`

Проверь аттестацию происхождения сборки (SLSA) для любого файла релиза (включая \`SHA256SUMS\`):

\`\`\`sh
gh attestation verify better-judge-${version}-chrome.zip -R iamnalinor/better-judge
gh attestation verify SHA256SUMS -R iamnalinor/better-judge
\`\`\`

Проверь SBOM-аттестацию для любого архива (\`chrome.zip\`, \`firefox.zip\`, \`sources.zip\`, \`.tgz\`):

\`\`\`sh
gh attestation verify better-judge-${version}-chrome.zip -R iamnalinor/better-judge --predicate-type https://spdx.dev/Document/v2.3
\`\`\`
EOF
