import type { AccessMode } from "./access-mode.ts";
import type { SettingsStorage } from "./settings-storage.ts";

import { CONTEST_SOLUTIONS, hostPattern } from "./judge-address.ts";
import { isRecord } from "./messages.ts";

export const AUTO_OPEN_KEY = "auto-open";

type Choices = readonly (readonly [pattern: string, isOn: boolean])[];

/** What the user has chosen, by host pattern. */
export const readChoices = async ({ storage }: SettingsStorage): Promise<Choices> => {
  const items = await storage.local.get(AUTO_OPEN_KEY);
  const stored = items[AUTO_OPEN_KEY];
  return Object.entries(isRecord(stored) ? stored : {}).map(
    ([pattern, isOn]) => [pattern, isOn === true] as const,
  );
};

const saveChoices = async ({ storage }: SettingsStorage, choices: Choices): Promise<void> => {
  await storage.local.set({ [AUTO_OPEN_KEY]: Object.fromEntries(choices) });
};

/** Host patterns whose sign-in pages open in Better Judge by themselves. */
export const readAutoOpen = async (api: SettingsStorage): Promise<string[]> => {
  const choices = await readChoices(api);
  return choices.filter(([, isOn]) => isOn).map(([pattern]) => pattern);
};

export const setAutoOpen = async (
  api: SettingsStorage,
  pattern: string,
  isOn: boolean,
): Promise<void> => {
  await saveChoices(api, [...(await readChoices(api)), [pattern, isOn]]);
};

/**
After the first sign-in in Better Judge the site opens in it by itself. A choice made by the user
stays, so a site that they have switched off stays off.
*/
export const startAutoOpen = async (api: SettingsStorage, pattern: string): Promise<void> => {
  const choices = await readChoices(api);
  if (choices.every(([known]) => known !== pattern)) {
    await saveChoices(api, [...choices, [pattern, true]]);
  }
};

/** Access to this site comes with the extension, so its choice outlives a lost permission. */
const BUILT_IN = hostPattern(CONTEST_SOLUTIONS);

export const isAutoOpenEnabled = (
  pattern: string,
  mode: AccessMode,
  isExplicit?: boolean,
): boolean => isExplicit ?? (mode === "auto" && pattern !== BUILT_IN);

/** Forgets the sites whose access is gone. */
export const forgetAutoOpen = async (
  api: SettingsStorage,
  hasAccess: (pattern: string) => Promise<boolean>,
): Promise<void> => {
  const choices = await readChoices(api);
  const kept = await Promise.all(
    choices.map(async (choice) => {
      const [pattern] = choice;
      return pattern === BUILT_IN || (await hasAccess(pattern)) ? [choice] : [];
    }),
  );
  const left = kept.flat();
  // Every write wakes the listeners of the storage.
  if (left.length < choices.length) {
    await saveChoices(api, left);
  }
};
