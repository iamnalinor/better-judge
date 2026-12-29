import { browser } from "@wxt-dev/browser";
import { useState } from "react";

import type { AccessDecision } from "../permissions/request-access.ts";

import {
  type AccessMode,
  ALL_SITES_PATTERN,
  hasAllSitesAccess,
  readAllSitesOrigins,
} from "../domain/access-mode.ts";
import { askBackground } from "../domain/ask-background.ts";
import { webPatterns } from "../domain/sites.ts";
import { useBrowserOperation } from "../permissions/browser-operations.tsx";
import {
  type AccessModeState,
  defaultAccessModeState,
  useSettingsSnapshot,
} from "../settings/use-sites.ts";

/** Follows the global access mode and all-sites permission across extension pages and browser settings. */
export const useAccessModeState = (): AccessModeState =>
  useSettingsSnapshot()?.access ?? defaultAccessModeState();

/** Revokes all-sites permissions added by global mode while preserving individually granted hosts. */
const hasSwitchedToManual = async (): Promise<boolean> => {
  const [isBroad, added] = await Promise.all([
    hasAllSitesAccess(browser),
    readAllSitesOrigins(browser),
  ]);
  const toRevoke = webPatterns([...(isBroad ? [ALL_SITES_PATTERN] : []), ...added]);
  if (toRevoke.length > 0) {
    await browser.permissions.remove({ origins: toRevoke });
    if (await hasAllSitesAccess(browser)) {
      return false;
    }
  }
  await askBackground({ type: "access-mode", mode: "manual" });
  return true;
};

/** Saves the granted all-sites mode and records which optional origins were newly added for it. */
const saveGrantedMode = async (
  mode: Exclude<AccessMode, "manual">,
  { allSiteOrigins, existingOrigins }: Pick<AccessModeState, "allSiteOrigins" | "existingOrigins">,
): Promise<void> => {
  const previous = await readAllSitesOrigins(browser);
  const existing = new Set(existingOrigins);
  const newlyAdded = allSiteOrigins.filter((origin) => !existing.has(origin));
  const addedOrigins = webPatterns([ALL_SITES_PATTERN, ...previous, ...newlyAdded]);
  await askBackground({ type: "access-mode", mode, addedOrigins });
};

export type AccessModeOutcome =
  | { readonly kind: "denied" }
  | { readonly kind: "granted"; readonly mode: Exclude<AccessMode, "manual"> }
  | { readonly kind: "manual"; readonly isRemoved: boolean };

/** Runs mode transitions through BrowserOperations without duplicating grant/revoke logic. */
export const useAccessModeActions = (
  accessState: AccessModeState,
  {
    onOutcome,
    onBusyChange,
    shouldResetOnDeny = false,
  }: {
    readonly onBusyChange?: (isBusy: boolean) => void;
    readonly onOutcome: (outcome: AccessModeOutcome) => void;
    readonly shouldResetOnDeny?: boolean;
  },
) => {
  const run = useBrowserOperation();
  const [busy, setBusy] = useState(false);
  const updateBusy = (isBusy: boolean) => {
    setBusy(isBusy);
    onBusyChange?.(isBusy);
  };

  const applyManual = async (operation: string): Promise<void> => {
    updateBusy(true);
    try {
      await run(
        operation,
        (async () => {
          const isRemoved = await hasSwitchedToManual();
          onOutcome({ kind: "manual", isRemoved });
        })(),
      );
    } finally {
      updateBusy(false);
    }
  };

  const applyBroad = async (
    mode: Exclude<AccessMode, "manual">,
    pending: Promise<AccessDecision>,
  ): Promise<void> => {
    updateBusy(true);
    try {
      await run(
        "permissions.request",
        (async () => {
          const decision = await pending;
          if (decision === "granted") {
            await saveGrantedMode(mode, accessState);
            onOutcome({ kind: "granted", mode });
            return;
          }
          if (shouldResetOnDeny) {
            await hasSwitchedToManual();
          }
          onOutcome({ kind: "denied" });
        })(),
      );
    } finally {
      updateBusy(false);
    }
  };

  return { applyBroad, applyManual, busy };
};
