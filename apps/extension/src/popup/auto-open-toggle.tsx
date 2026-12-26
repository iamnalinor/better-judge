import { browser } from "@wxt-dev/browser";
import { useEffect, useState } from "react";

import { readAutoOpen, setAutoOpen } from "../domain/auto-open.ts";

/** Switches the automatic opening of one site. The settings list the same choice for all sites. */
export const AutoOpenToggle = ({ pattern }: { readonly pattern: string }) => {
  const [isOn, setIsOn] = useState<boolean>();
  useEffect(() => {
    const load = async (): Promise<void> => {
      const patterns = await readAutoOpen(browser);
      setIsOn(patterns.includes(pattern));
    };
    void load();
  }, [pattern]);
  return (
    <label className="-my-2 flex min-h-11 cursor-pointer items-center gap-2 text-subhead text-ink">
      <input
        checked={isOn === true}
        className="size-4 cursor-pointer accent-ink"
        disabled={isOn === undefined}
        onChange={async (event) => {
          setIsOn(event.target.checked);
          await setAutoOpen(browser, pattern, event.target.checked);
        }}
        type="checkbox"
      />
      Открывать автоматически
    </label>
  );
};
