import { SiteCheckbox } from "../settings/site-checkbox.tsx";
import { useSites } from "../settings/use-sites.ts";

/** Switches the automatic opening of one site. The settings list the same choice for all sites. */
export const AutoOpenToggle = ({ pattern }: { readonly pattern: string }) => {
  const isOn = useSites()?.find((site) => site.pattern === pattern)?.isAutoOpen;
  return (
    <label className="-my-2 flex min-h-11 cursor-pointer items-center gap-2 text-subhead text-ink">
      <SiteCheckbox setting="auto-open" pattern={pattern} isOn={isOn} />
      Открывать автоматически
    </label>
  );
};
