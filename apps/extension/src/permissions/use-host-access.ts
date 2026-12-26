import { browser } from "@wxt-dev/browser";
import { useEffect, useState } from "react";

import type { InstanceRef } from "@better-judge/contract";

import { hostPattern } from "../domain/judge-address.ts";

export type HostAccess = "checking" | "denied" | "granted";

/** Follows the host permission, which the user can grant or revoke in the browser at any time. */
export const useHostAccess = (instance: InstanceRef): HostAccess => {
  const pattern = hostPattern(instance);
  const [access, setAccess] = useState<HostAccess>("checking");
  useEffect(() => {
    let isActive = true;
    const check = async (): Promise<void> => {
      const isGranted = await browser.permissions.contains({ origins: [pattern] });
      if (isActive) {
        setAccess(isGranted ? "granted" : "denied");
      }
    };
    const onChange = (): void => {
      void check();
    };
    browser.permissions.onAdded.addListener(onChange);
    browser.permissions.onRemoved.addListener(onChange);
    onChange();
    return () => {
      isActive = false;
      browser.permissions.onAdded.removeListener(onChange);
      browser.permissions.onRemoved.removeListener(onChange);
    };
  }, [pattern]);
  return access;
};
