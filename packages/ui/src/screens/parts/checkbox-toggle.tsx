import type { JSX, ReactNode } from "react";

import { Check } from "../../kit/primitives/icons.tsx";

export const CheckboxToggle = ({
  children,
  className = "",
  checked,
  onToggle,
}: {
  readonly children: ReactNode;
  readonly className?: string;
  readonly checked: boolean;
  readonly onToggle: (isChecked: boolean) => void;
}): JSX.Element => (
  <label
    className={`bj-press flex h-8 cursor-pointer items-center gap-2 rounded-md border pr-2.5 pl-2 text-footnote text-ink select-none ${checked ? "border-rule2 bg-wash" : "border-rule bg-card not-disabled:hover:bg-wash"} ${className}`.trim()}
  >
    <input
      checked={checked}
      className="peer sr-only"
      onChange={(event) => {
        onToggle(event.target.checked);
      }}
      type="checkbox"
    />
    <span
      aria-hidden="true"
      className={`flex size-4 flex-none items-center justify-center rounded-sm border peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-def ${checked ? "border-ink bg-ink text-paper" : "border-rule2 bg-card text-transparent"}`}
    >
      <Check size={11} />
    </span>
    {children}
  </label>
);
