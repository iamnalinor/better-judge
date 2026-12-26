# Выпуск расширения

Первую версию владелец отправляет в магазины вручную. Тексты лежат в [store/listing.md](../apps/extension/store/listing.md) и [store/review.md](../apps/extension/store/review.md), политика — в [privacy.md](privacy.md).

## До первой отправки

- [ ] Влить расширение в `main`, иначе ссылка на политику не откроется.
- [ ] Подтвердить право распространять шрифт HSE Sans или заменить его. Он входит в сборку.
- [ ] Подтвердить Firefox ID `better-judge@iamnalinor.github.io`. После публикации его не сменить.
- [ ] Приложить к сборке тексты лицензий Pyodide, LLVM и других библиотек. Сейчас их в ней нет.
- [ ] Проверить расширение на настоящем `contest.solutions`.
- [ ] Завести тестовую учётную запись eJudge для проверяющих.
- [ ] Снять картинки 1280×800.

## Собрать архивы

Подними версию командой `bun run version`, влей изменение и собери архивы из чистого `main`:

```sh
bun install --frozen-lockfile
bun run tsc -b
bun run --cwd apps/extension assets
bun run --cwd apps/extension build
bun run --cwd apps/extension check
bun run --cwd apps/extension zip
apps/extension/scripts/pack-sources.sh better-judge-sources.zip
```

Архивы для Chrome и Firefox появятся в `apps/extension/dist`. `better-judge-sources.zip` нужен только Firefox. Задание `extension-sources` в CI собирает расширение из такого же архива на другой архитектуре и сравнивает все файлы со сборкой для Firefox.

## Отправить

1. **Chrome.** Зарегистрируйся в [панели разработчика](https://chrome.google.com/webstore/devconsole), оплати разовый взнос и включи двухэтапную проверку. Загрузи архив, заполни карточку и раздел Privacy practices.
2. **Firefox.** Открой [Developer Hub](https://addons.mozilla.org/developers/), выбери публикацию на сайте и загрузи архив. На вопрос об исходниках ответь «да» и приложи `better-judge-sources.zip`.

Chrome [обычно проверяет несколько дней, иногда до нескольких недель](https://developer.chrome.com/docs/webstore/review-process). Если ответа нет больше трёх недель, напиши в поддержку.
