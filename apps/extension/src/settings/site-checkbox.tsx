import { askBackground } from "../domain/ask-background.ts";
import { useBrowserOperation } from "../permissions/browser-operations.tsx";

/** Show only the last value confirmed by storage. */
export const SiteCheckbox = ({
  isOn,
  label,
  pattern,
}: {
  readonly isOn: boolean | undefined;
  readonly label?: string;
  readonly pattern: string;
}) => {
  const run = useBrowserOperation();
  return (
    <input
      aria-label={label}
      checked={isOn === true}
      className="size-4 accent-ink cursor-pointer"
      disabled={isOn === undefined}
      onChange={async (event) => {
        await run(
          "storage.local.set",
          askBackground({ type: "setting", key: "banner", pattern, isOn: event.target.checked }),
        );
      }}
      type="checkbox"
    />
  );
};
