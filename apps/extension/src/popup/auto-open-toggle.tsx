import { isAutoOpenEnabled } from "../domain/auto-open.ts";
import { useAppMessages } from "../messages.ts";
import { SiteCheckbox } from "../settings/site-checkbox.tsx";
import { useSettingsSnapshot } from "../settings/use-sites.ts";

/** Switches the automatic opening of one site. The settings list the same choice for all sites. */
export const AutoOpenToggle = ({ pattern }: { readonly pattern: string }) => {
  const m = useAppMessages();
  const snapshot = useSettingsSnapshot();
  const found = snapshot?.sites.find((site) => site.pattern === pattern);
  const fallback =
    snapshot === undefined ? undefined : isAutoOpenEnabled(snapshot.access.effectiveMode);
  const isOn = found === undefined ? fallback : found.isAutoOpen;
  return (
    <label className="-my-2 flex min-h-11 cursor-pointer items-center gap-2 text-subhead text-ink">
      <SiteCheckbox isOn={isOn} pattern={pattern} setting="auto-open" />
      {m.autoOpen}
    </label>
  );
};
