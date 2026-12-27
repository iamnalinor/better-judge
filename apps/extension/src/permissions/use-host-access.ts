import { browser } from "@wxt-dev/browser";
import { useEffect, useState } from "react";

import type { InstanceRef } from "@better-judge/contract";

import { diagnostic } from "../domain/diagnostic.ts";

import { hostPattern } from "../domain/judge-address.ts";

export type HostAccess = "checking" | "denied" | "granted" | { readonly failed: string };

/** Follows the host permission, which the user can grant or revoke in the browser at any time. */
export const useHostAccess = (instance: InstanceRef): HostAccess => {
  const pattern = hostPattern(instance);
  const [access, setAccess] = useState<HostAccess>("checking");
  useEffect(() => {
    // A check started before revocation can finish after the new one.
    let generation = 0;
    const check = async (): Promise<void> => {
      generation += 1;
      const current = generation;
      let next: HostAccess;
      try {
        const isGranted = await browser.permissions.contains({ origins: [pattern] });
        next = isGranted ? "granted" : "denied";
      } catch (error) {
        next = { failed: diagnostic(`permissions.contains(${pattern})`, error) };
      }
      if (current === generation) {
        setAccess(next);
      }
    };
    const onChange = (): void => {
      void check();
    };
    browser.permissions.onAdded.addListener(onChange);
    browser.permissions.onRemoved.addListener(onChange);
    onChange();
    return () => {
      generation += 1;
      browser.permissions.onAdded.removeListener(onChange);
      browser.permissions.onRemoved.removeListener(onChange);
    };
  }, [pattern]);
  return access;
};
