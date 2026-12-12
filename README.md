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

## Подробнее

- [Тестовые контейнеры eJudge](docker/ejudge/README.md)
- [Браузерный запуск решений](packages/runner/README.md)
- [UI-библиотека](packages/ui/README.md)
- [Авторизация](packages/auth/README.md)
- [Расширение для браузера](apps/extension/README.md)

Для проверки изменений запусти `bun run lint` и `bun run test`. Команда `bun run build` собирает проект.
