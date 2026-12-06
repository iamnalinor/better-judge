# Better Judge

Провайдер-агностичные библиотеки для тестирующих систем и встраиваемый UI контестов.

```text
better-judge/
├── packages/
│   ├── contract/         # доменный контракт провайдера, capabilities и модели
│   ├── provider-ejudge/  # провайдер eJudge (JSON + legacy HTML)
│   ├── provider-mock/    # офлайн-провайдер для разработки UI и стенда
│   ├── auth/             # сессии и учётные данные
│   ├── transport-ext/    # транспорт браузерного расширения MV3
│   ├── adapters/         # детектор и адаптеры сайтов
│   ├── runner/           # изолированный локальный запуск решений (WASM)
│   └── ui/               # встраиваемые экраны, виджеты хедера и редактор
├── apps/
│   ├── extension/        # браузерное расширение (Chrome + Firefox MV3)
│   └── mock/             # стенд с мок-провайдером
├── e2e/                  # сквозные тесты
└── .github/workflows/    # CI
```

- `bun install` — установка зависимостей и Git-хука (Bun 1.4.3).
- `bun run lint` — формат, ESLint, `tsc`, Knip, jscpd и dependency-cruiser.
- `bun run test` — тесты Vitest. Тесты пакета живут в `packages/<пакет>/tests/`, исходники — в `src/`.
- `bun run build` — сборка всех библиотек через TypeScript project references.
- `bun run clean` — очистка всех `dist/` и `.cache/tsc`. Перед полной пересборкой удаляйте их вместе: сохранённый `tsBuildInfoFile` может пометить проект актуальным даже после удаления `dist/`.

## Лицензия

Код Better Judge распространяется по [PolyForm Noncommercial 1.0.0](LICENSE) (PolyForm-Noncommercial-1.0.0). Сторонние зависимости и материалы сохраняют лицензии и уведомления своих правообладателей.
