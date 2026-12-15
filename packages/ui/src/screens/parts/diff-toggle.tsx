import type { JSX, ReactNode } from "react";

import { Check } from "../../kit/primitives/icons.tsx";

/** Checkbox-style toggle that switches a view between plain content and its diff. */
export const DiffToggle = ({
  children,
  className = "",
  isShowingDiff,
  onToggle,
}: {
  readonly children: ReactNode;
  readonly className?: string;
  readonly isShowingDiff: boolean;
  readonly onToggle: (isChecked: boolean) => void;
}): JSX.Element => (
  <label
    className={`bj-press flex h-8 cursor-pointer items-center gap-2 rounded-md border pr-2.5 pl-2 text-footnote text-ink select-none ${isShowingDiff ? "border-rule2 bg-wash" : "border-rule bg-card not-disabled:hover:bg-wash"} ${className}`.trim()}
  >
    <input
      checked={isShowingDiff}
      className="peer sr-only"
      onChange={(event) => {
        onToggle(event.target.checked);
      }}
      type="checkbox"
    />
    <span
      aria-hidden="true"
      className={`flex size-4 flex-none items-center justify-center rounded-sm border peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-def ${isShowingDiff ? "border-ink bg-ink text-paper" : "border-rule2 bg-card text-transparent"}`}
    >
      <Check size={11} />
    </span>
    {children}
  </label>
);
