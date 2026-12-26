# `@better-judge/ui`

Здесь перечислены импорты для работы внутри репозитория. Если подключаешь Better Judge к другому приложению, смотри [публичные точки входа](integration.md).

## Точки входа

- `@better-judge/ui` — стор `createContestApp`, провайдер `ContestAppProvider`, адаптер роутера и базовые компоненты.
- `@better-judge/ui/editor` — компонент `CodeEditor` с заменой на `<textarea>` до загрузки Monaco.
- `@better-judge/ui/monaco-preload` — легковесная функция `preloadMonaco(): void` без импорта React для предварительной загрузки чанка редактора (например, при наведении на ссылку раздела контестов).
- `@better-judge/ui/local-run` — панель локального запуска `LocalRunPanel`, отображение итогов `LocalRunResult` и дифф вывода `DiffView`.
- `@better-judge/ui/react-router` — опциональный адаптер для `react-router`.
- `@better-judge/ui/source.css` — подключение классов `@better-judge/ui` в Tailwind v4 хоста через `@source`.
- `@better-judge/ui/tokens.example.css` — примеры CSS-переменных (светлая и тёмная темы).

## Интеграция Vite

Редактор кода загружает `monaco-editor` из отдельного чанка при первом обращении. Базовый Web Worker загружается через Vite-запрос `?worker`.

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

`dist/editor/monaco-bundle.js` динамически импортирует `monaco-editor/editor/editor.worker.js?worker`. Загрузчик вызывает экспорт по умолчанию через `new EditorWorker({ name: label })`.

- **Vite** преобразует импорт с `?worker` в конструктор воркера. Настройка `optimizeDeps.exclude` приведена выше.
- **Для других сборщиков** настройте плагин, загрузчик или алиас, который предоставит такой же конструктор. Сборка может завершиться успешно и с обычным JS-модулем по этому пути. Тогда ошибка проявится при создании воркера.

Если хост заранее устанавливает `globalThis.MonacoEnvironment.getWorker` или `getWorkerUrl`, редактор использует фабрику хоста. Это подходит, например, для расширения браузера со статически скопированным воркером. Сборщик всё равно анализирует динамический импорт с `?worker`. Если ему нужен алиас, в этом случае достаточно заглушки для указанного пути, поскольку загрузчик пропустит импорт при выполнении.

### Content Security Policy (CSP)

Для работы воркера Monaco и динамических стилей темы в CSP хоста должны быть разрешены:

- `worker-src 'self' blob:` — запуск базового редакторного воркера Monaco (из собранного ассета или `blob:`-обёртки в dev/cross-origin окружении);
- `script-src 'self'` — загрузка ленивого JS-чанка Monaco и его воркера (если хост также подключает WASM-раннер локального запуска, добавьте `'wasm-unsafe-eval'`);
- `style-src 'self' 'unsafe-inline'` — Monaco добавляет CSS-правила темы редактора;
- `font-src 'self' data:` — шрифт иконок Codicon, используемый в виджетах поиска и подсказок Monaco.

## Единый вход eJudge

Создайте провайдер через `createEjudgeProvider`, примените `withAdapters(rawProvider, adapters)` и передайте результат в `createContestApp`. В транспорте должен быть доступен POST к `new-register` и `new-client` одного экземпляра eJudge. При нестандартном пути укажите `registrationPath(instance)` в настройках провайдера.

`ContestsView` направляет гостя на `LoginView`. После успешного входа открывается каталог аккаунта, а при явном безопасном `next` открывается соответствующая страница через отдельную сессию контеста. Если у первого подходящего адаптера с каталогом есть `SiteAdapter.catalog`, Better Judge пересекает его список с каталогом аккаунта по `contestId` и использует заголовки сайта. Если совпадений нет, в списке остаются все контесты аккаунта. Фоновая загрузка работает с итоговым списком. Если запрос к каталогу сайта завершился ошибкой, на экране списка можно повторить запрос. `SiteAdapter.decorate` применяется к открытым и обновлённым сессиям контестов, поэтому `status`, `variant` и `deadlines` можно подменить средствами адаптера. При пустом или недоступном `variant` показываются все задачи контеста.

Передайте сноску хоста в `<LoginView footnote={…} />`, а свой заголовок вместо «Вход в ejudge» — в `title`. Если у хоста уже есть логин и пароль, передайте в `takeFilled` функцию, которая вернёт их один раз и сразу забудет: форма заполнится, но вход начнётся только по кнопке. С `createContestRoutes` передайте обёртку в параметре `login`. `AccountMenu` завершает общий вход и открытые сессии контестов.

Чтобы восстановить вход после перезагрузки, передайте `accountSnapshots` в `createEjudgeProvider`. В `stage(snapshot)` сложите кандидата по объекту `snapshot.user`. Сохраняйте его, когда подписка `app.subscribeSessions` увидит этот объект через `app.account?.getUser()`. В `load(instance)` верните последний снимок данного экземпляра, а в `forget(snapshot)` удалите только совпадающую пару. До показа защищённых маршрутов вызовите `await app.account?.restore(signal)`. Для дочерних сессий `rememberSession` работает с обоими способами открытия, принятие проверяется через `app.getSessionUser(snapshot.ref)`. Если хост восстанавливает дочерние снимки через `rawProvider.restoreSession`, делайте это после восстановления аккаунта, проверяйте идентичность участника и применяйте декоратор перед `app.setSession`. Храните снимки в отдельном хранилище сессий.
