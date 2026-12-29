import { askBackground } from "../domain/ask-background.ts";
import { useBrowserOperation } from "../permissions/browser-operations.tsx";

/** Both windows show only the last value confirmed by storage. */
export const SiteCheckbox = ({
  isOn,
  label,
  pattern,
  setting,
}: {
  readonly isOn: boolean | undefined;
  readonly label?: string;
  readonly pattern: string;
  readonly setting: "auto-open" | "banner";
}) => {
  const run = useBrowserOperation();
  return (
    <input
      aria-label={label}
      checked={isOn === true}
      className="size-4 cursor-pointer accent-ink"
      disabled={isOn === undefined}
      onChange={async (event) => {
        await run(
          `storage.local.set ${setting} (${pattern})`,
          askBackground({ type: "setting", key: setting, pattern, isOn: event.target.checked }),
        );
      }}
      type="checkbox"
    />
  );
};
