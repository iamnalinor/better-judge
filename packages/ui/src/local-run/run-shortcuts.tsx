import type { JSX } from "react";

import { useMessages } from "../i18n/messages.ts";
import { Kbd, SHORTCUTS } from "../kit/primitives/kbd.tsx";

export const RunShortcuts = ({ canRun }: { readonly canRun: boolean }): JSX.Element => {
  const m = useMessages();
  return (
    <div className="hidden min-h-9 flex-none flex-wrap items-center gap-x-5 gap-y-1.5 border-t border-rule px-5 py-1.5 text-caption text-faint lg:flex">
      {canRun && (
        <span className="inline-flex items-center gap-1.5">
          {m.run} <Kbd keys={SHORTCUTS.run} />
        </span>
      )}
      <span className="inline-flex items-center gap-1.5">
        {m.submit} <Kbd keys={SHORTCUTS.submit} />
      </span>
      <span className="inline-flex items-center gap-1.5">
        {m.newTest} <Kbd keys={SHORTCUTS.addTest} />
      </span>
    </div>
  );
};
