import type { JSX } from "react";

import { Kbd, SHORTCUTS } from "../kit/primitives/kbd.tsx";

export const RunShortcuts = ({ canRun }: { readonly canRun: boolean }): JSX.Element => (
  <div className="hidden min-h-9 flex-none flex-wrap items-center gap-x-5 gap-y-1.5 border-t border-rule px-5 py-1.5 text-caption text-faint lg:flex">
    {canRun && (
      <span className="inline-flex items-center gap-1.5">
        Запустить <Kbd keys={SHORTCUTS.run} />
      </span>
    )}
    <span className="inline-flex items-center gap-1.5">
      Отправить <Kbd keys={SHORTCUTS.submit} />
    </span>
    <span className="inline-flex items-center gap-1.5">
      Новый тест <Kbd keys={SHORTCUTS.addTest} />
    </span>
  </div>
);
