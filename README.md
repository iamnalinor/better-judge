# Better Judge

Better Judge — рабочее место для участника контеста в [eJudge](https://ejudge.ru/). Открой контест, прочитай условие и напиши решение на C, C++ или Python в редакторе рядом.

Нажми «Запустить», чтобы проверить код в браузере на примерах из условия или на своем вводе. Версии компилятора и ограничения могут отличаться от серверных. «Отправить» передает решение в eJudge. Его вердикт и баллы появятся в том же окне.

Сайт курса может встроить этот интерфейс рядом с учебными материалами. Пакет [`@iamnalinor/better-judge`](https://github.com/users/iamnalinor/packages/npm/package/better-judge) доступен в GitHub Packages. Подключение к сайту конспектов ФКН ВШЭ в работе.

## Локальный стенд

Для пробного контеста используй учебный eJudge в Docker. Понадобятся [Bun](https://bun.sh/) 1.4.3 и Docker. Выполни команды из корня репозитория.

```sh
bun install --frozen-lockfile
bun run tsc -b
docker compose -f docker/compose.yml up -d --wait ejudge-3-14-0
bun run --cwd apps/mock assets
bun run --cwd apps/mock dev
```

Открой <http://127.0.0.1:5173/?provider=ejudge&target=3.14.0&contest_id=1> (если порт 5173 занят, Vite выведет другой адрес). Войди под тестовой учетной записью `bj-alice` с паролем `test-only-alice` и открой контест **BJ Full**. Тестовый eJudge слушает только `127.0.0.1:8081`. Учебные посылки уходят туда же.

Без параметров `provider` и `target` откроется демо с готовыми данными и имитацией запусков. Как запустить вторую версию eJudge, сменить порт или проверить сценарий в браузере, описано в [README стенда](apps/mock/README.md).

## Проверяемый выпуск пакета

[Publish verified Better Judge](.github/workflows/publish-verified.yml) готовит аттестованные выпуски из `main` исходного репозитория. Workflow сверяет первый родительский коммит с `source_sha`, проверяет, что release-коммит меняет только версии пакетов, и тестирует собранный архив. Пробный запуск по умолчанию заканчивается на проверке архива. Для выпуска нужны явный параметр `publish` и переменная `ATTESTED_RELEASE_ENABLED=true`.

При выпуске GitHub аттестует один архив и файл `SHA256SUMS` в одном заявлении. Workflow публикует проверенный архив с тегом `next`, сверяет тег `latest` с его значением до выпуска, затем скачивает пакет заново и сравнивает контрольную сумму и байты.

Чтобы проверить скачанный архив, передай доверенное значение `integrity` из lockfile в формате `sha512-…` и полный SHA release-коммита. Скрипту нужны OpenSSL и [GitHub CLI с поддержкой проверки аттестаций](https://cli.github.com/manual/gh_attestation_verify).

```sh
bash .github/scripts/verify-release-archive.sh ./better-judge.tgz SHA512_SRI RELEASE_SHA
```

## Подробнее

- [Тестовые контейнеры eJudge](docker/ejudge/README.md)
- [Браузерный запуск решений](packages/runner/README.md)
- [UI-библиотека](packages/ui/README.md)
- [Авторизация](packages/auth/README.md)
- [Расширение для браузера](apps/extension/README.md)

Для проверки изменений запусти `bun run lint` и `bun run test`. Команда `bun run build` собирает проект.

## Лицензия

Код Better Judge распространяется по [PolyForm Noncommercial 1.0.0](LICENSE) (PolyForm-Noncommercial-1.0.0). Сторонние зависимости и материалы сохраняют лицензии и уведомления своих правообладателей.
