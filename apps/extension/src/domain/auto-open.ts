import type { SettingsStorage } from "./settings-storage.ts";

import { CONTEST_SOLUTIONS, hostPattern } from "./judge-address.ts";
import { isRecord } from "./messages.ts";

const NATIVE_PATTERNS = [hostPattern(CONTEST_SOLUTIONS)];

export const AUTO_OPEN_KEY = "auto-open";

type Choices = readonly (readonly [pattern: string, isOn: boolean])[];

/** What the user has chosen, by host pattern. */
const readChoices = async ({ storage }: SettingsStorage): Promise<Choices> => {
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
  const choices = new Map([
    ...NATIVE_PATTERNS.map((pattern) => [pattern, true] as const),
    ...(await readChoices(api)),
  ]);
  return [...choices.keys()].filter((pattern) => choices.get(pattern) === true);
};

export const setAutoOpen = async (
  api: SettingsStorage,
  pattern: string,
  isOn: boolean,
): Promise<void> => {
  await saveChoices(api, [...(await readChoices(api)), [pattern, isOn]]);
};

/** Forgets the sites whose access is gone. The choice for a native site stays. */
export const forgetAutoOpen = async (
  api: SettingsStorage,
  hasAccess: (pattern: string) => Promise<boolean>,
): Promise<void> => {
  const choices = await readChoices(api);
  const kept = await Promise.all(
    choices.map(async (choice) => {
      const [pattern] = choice;
      return NATIVE_PATTERNS.includes(pattern) || (await hasAccess(pattern)) ? [choice] : [];
    }),
  );
  const left = kept.flat();
  // Every write wakes the listeners of the storage.
  if (left.length < choices.length) {
    await saveChoices(api, left);
  }
};
