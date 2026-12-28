import { CONTEST_SOLUTIONS, hostPattern } from "../domain/judge-address.ts";
import { SiteCheckbox } from "../settings/site-checkbox.tsx";
import { useSettingsSnapshot } from "../settings/use-sites.ts";

const BUILT_IN = hostPattern(CONTEST_SOLUTIONS);

/** Switches the automatic opening of one site. The settings list the same choice for all sites. */
export const AutoOpenToggle = ({ pattern }: { readonly pattern: string }) => {
  const snapshot = useSettingsSnapshot();
  const found = snapshot?.sites.find((site) => site.pattern === pattern);
  const fallback =
    snapshot === undefined
      ? undefined
      : pattern !== BUILT_IN && snapshot.access.effectiveMode === "auto";
  const isOn = found === undefined ? fallback : found.isAutoOpen;
  return (
    <label className="-my-2 flex min-h-11 cursor-pointer items-center gap-2 text-subhead text-ink">
      <SiteCheckbox isOn={isOn} pattern={pattern} setting="auto-open" />
      Открывать автоматически
    </label>
  );
};
