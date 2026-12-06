# `@better-judge/ui`

Провайдер-агностичный UI-слой Better Judge: внешний стор приложения, адаптер роутера, базовый кит компонентов, ленивый редактор кода на Monaco и панель локального запуска.

## Точки входа

- `@better-judge/ui` — стор `createContestApp`, провайдер `ContestAppProvider`, адаптер роутера и базовый кит компонентов.
- `@better-judge/ui/editor` — компонент `CodeEditor` с fallback на `<textarea>` до загрузки Monaco.
- `@better-judge/ui/monaco-preload` — легковесная функция `preloadMonaco(): void` без импорта React для предварительной загрузки чанка редактора (например, при наведении на ссылку раздела контестов).
- `@better-judge/ui/local-run` — панель локального запуска `LocalRunPanel`, отображение итогов `LocalRunResult` и дифф вывода `DiffView`.
- `@better-judge/ui/react-router` — опциональный адаптер для `react-router`.
- `@better-judge/ui/source.css` — подключение классов `@better-judge/ui` в Tailwind v4 хоста через `@source`.
- `@better-judge/ui/tokens.example.css` — референсные значения семантических CSS-токенов (светлая и тёмная темы).

## Интеграция Vite

Редактор кода загружает `monaco-editor` и его базовый Web Worker динамически внутри `dist/editor/monaco-loader.js` через Vite-запрос `?worker`.

### `vite.config.ts`

Исключите `@better-judge/ui` из `optimizeDeps`, чтобы Vite обрабатывал worker-импорт внутри пакета напрямую, а не прогонял его через esbuild pre-bundling:

```ts
import { defineConfig } from "vite";

export default defineConfig({
  optimizeDeps: {
    exclude: ["@better-judge/ui"],
  },
});
```

Чтобы чанк Monaco не попадал в основной бандл хоста, импортируйте `preloadMonaco` из `@better-judge/ui/monaco-preload` (модуль не тянет ни React, ни `monaco-editor` статически) и вызывайте его при наведении/фокусе на ссылку контестов или при входе в раздел:

```tsx
import { preloadMonaco } from "@better-judge/ui/monaco-preload";

export function ContestsLink() {
  return (
    <a href="/contests" onPointerEnter={preloadMonaco} onFocus={preloadMonaco}>
      Контесты
    </a>
  );
}
```

### Сборщики без встроенной поддержки `?worker` и `MonacoEnvironment`

`dist/editor/monaco-loader.js` динамически импортирует `monaco-editor/editor/editor.worker.js?worker`. Загрузчик вызывает экспорт по умолчанию через `new EditorWorker({ name: label })`.

- **Vite** преобразует импорт с `?worker` в конструктор воркера. Настройка `optimizeDeps.exclude` приведена выше.
- **Для других сборщиков** настройте плагин, загрузчик или алиас, который предоставит такой же конструктор. Сборка может завершиться успешно и с обычным JS-модулем по этому пути. Тогда ошибка проявится при создании воркера.

Если хост заранее устанавливает `globalThis.MonacoEnvironment.getWorker` или `getWorkerUrl`, редактор использует фабрику хоста. Это подходит, например, для расширения браузера со статически скопированным воркером. Сборщик всё равно анализирует динамический импорт с `?worker`. Если ему нужен алиас, в этом случае достаточно заглушки для указанного пути, поскольку загрузчик пропустит импорт при выполнении.

### Content Security Policy (CSP)

Для работы воркера Monaco и динамических стилей темы в CSP хоста должны быть разрешены:

- `worker-src 'self' blob:` — запуск базового редакторного воркера Monaco (из собранного ассета или `blob:`-обёртки в dev/cross-origin окружении);
- `script-src 'self'` — загрузка ленивого JS-чанка Monaco и его воркера (если хост также подключает WASM-раннер локального запуска, добавьте `'wasm-unsafe-eval'`);
- `style-src 'self' 'unsafe-inline'` — Monaco динамически инжектит CSS-правила темы редактора;
- `font-src 'self' data:` — шрифт иконок Codicon, используемый в виджетах поиска и подсказок Monaco.
