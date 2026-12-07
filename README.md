# Better Judge

Провайдер-агностичные библиотеки для тестирующих систем и встраиваемый UI контестов.

```text
better-judge/
├── packages/
│   ├── contract/         # доменный контракт провайдера, capabilities и модели
│   ├── provider-ejudge/  # провайдер eJudge (JSON + legacy HTML)
│   ├── auth/             # сессии и учётные данные
│   ├── transport-ext/    # транспорт браузерного расширения MV3
│   ├── adapters/         # детектор и адаптеры сайтов
│   ├── runner/           # изолированный локальный запуск решений (WASM)
│   └── ui/               # встраиваемые экраны, виджеты хедера и редактор
├── apps/
│   ├── extension/        # браузерное расширение (Chrome + Firefox MV3)
│   └── mock/             # локальный dev-стенд поверх живого Docker eJudge
├── e2e/                  # сквозные тесты
└── .github/workflows/    # CI
```

- `bun install` — установка зависимостей и Git-хука (Bun 1.4.3).
- `bun run lint` — формат, ESLint, `tsc`, Knip, jscpd и dependency-cruiser.
- `bun run test` — тесты Vitest. Тесты пакета живут в `packages/<пакет>/tests/`, исходники — в `src/`.
- `bun run build` — сборка всех библиотек через TypeScript project references.
- `bun run clean` — очистка всех `dist/` и `.cache/tsc`. Перед полной пересборкой удаляйте их вместе: сохранённый `tsBuildInfoFile` может пометить проект актуальным даже после удаления `dist/`.

## Локальный стенд

```sh
bun install --frozen-lockfile --ignore-scripts
bun x tsc -b
docker compose -f docker/compose.yml up -d ejudge-3-14-0
bun run --cwd apps/mock dev
```

Откройте адрес Vite и войдите под тестовым аккаунтом `bj-alice` с паролем
`test-only-alice`. После входа откроется каталог. Выберите **BJ Full** или
откройте задачу по прямой ссылке, например `/contests/1/problem/1`. «Твики» переключают состояние связи, возможности контеста и сценарии
локального запуска. Посылки работают через Docker eJudge. Таблица результатов скрыта, пока
провайдер не предоставляет рейтинг контеста. Для проверки экрана включите
«Демонстрационную таблицу результатов» в «Твиках».
