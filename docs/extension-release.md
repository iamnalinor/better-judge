# Выпуск расширения

Первую версию владелец отправляет в магазины вручную. Тексты лежат в [store/listing.md](../apps/extension/store/listing.md) и [store/review.md](../apps/extension/store/review.md), политика — в [privacy.md](privacy.md).

## До первой отправки

- [ ] Влить расширение в `main`, иначе ссылка на политику не откроется.
- [ ] Приложить к сборке тексты лицензий Pyodide, LLVM и других библиотек. Сейчас их в ней нет.
- [ ] Проверить расширение на настоящем `contest.solutions`.
- [ ] Подготовить наш тестовый стенд eJudge и тестовый аккаунт для проверяющих (вместо логина на `contest.solutions`).
- [ ] Снять картинки 1280×800.

## Собрать архивы

Для первой подачи оставь текущую версию в `apps/extension/package.json`, если она ещё не загружалась в магазины.

- **Обновление только расширения:** измени `version` только в `apps/extension/package.json` и обнови lock-файл командой `bun install --lockfile-only --ignore-scripts`.
- **Совместный выпуск с библиотекой:** запусти `bun run version 0.1.4` (с нужным номером). Это обновит и `packages/better-judge/package.json`, что после слияния в `main` автоматически запустит workflow [Publish](../.github/workflows/publish.yml) для пакета в GitHub Packages (подробнее — в [releasing.md](releasing.md)).

Влей изменение и собери архивы из чистого `main` с выключенным `WXT_E2E`:

```sh
bun install --frozen-lockfile
bun run tsc -b
rm -rf apps/extension/dist
unset WXT_E2E
bun run --cwd apps/extension assets
bun run --cwd apps/extension zip
bun run --cwd apps/extension check:zip
apps/extension/scripts/pack-sources.sh better-judge-sources.zip
```

`zip` один раз собирает и упаковывает релизные архивы в `apps/extension/dist/better-judge-<версия>-chrome.zip` и `apps/extension/dist/better-judge-<версия>-firefox.zip`. `check:zip` распаковывает именно эти ZIP во временные каталоги и запускает для них проверку манифеста, локалей, отсутствия удалённого кода и `web-ext lint`. `better-judge-sources.zip` нужен только Firefox. Задание `extension-sources` в CI проверяет кэш `wasi-sdk` без сети, пересобирает Firefox ZIP из архива исходников на ARM64 и сравнивает распакованное содержимое со сборкой x64.

Для ручной подачи бери проверенные архивы того же зелёного SHA.

## Отправить

1. **Chrome.** Зарегистрируйся в [панели разработчика](https://chrome.google.com/webstore/devconsole), оплати разовый взнос и включи двухэтапную проверку. Загрузи `better-judge-<версия>-chrome.zip`, заполни карточку (доступны локали `ru` и `en`), раздел Privacy practices и вкладку **Test instructions** (адрес нашего стенда eJudge, тестовый аккаунт и шаги проверки).
   До отправки посмотри, предупреждает ли панель о долгой проверке из-за необязательного доступа ко всем сайтам. Если да, замени его в манифесте списком известных серверов eJudge.
2. **Firefox.** Открой [Developer Hub](https://addons.mozilla.org/developers/), выбери публикацию на сайте и загрузи `better-judge-<версия>-firefox.zip`. На вопрос об исходниках ответь «да» и приложи `better-judge-sources.zip`. На странице **Describe Add-on** отметь наличие политики конфиденциальности и вставь текст из [privacy.md](privacy.md), выбери лицензию (`PolyForm Noncommercial 1.0.0`, текст из [LICENSE](../LICENSE)), а в закрытые **Notes for Reviewers** вставь заметки из [store/review.md](../apps/extension/store/review.md) вместе с адресом стенда, тестовым аккаунтом и шагами входа, запуска теста и отправки решения.

Chrome [обычно проверяет несколько дней, иногда до нескольких недель](https://developer.chrome.com/docs/webstore/review-process). Если ответа нет больше трёх недель, напиши в поддержку. При ошибке в опубликованной версии выпусти исправление с новым номером (в AMO также доступен откат версии в Developer Hub).
