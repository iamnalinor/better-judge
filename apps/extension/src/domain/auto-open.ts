import type { InstanceRef } from "@better-judge/contract";

import type { SettingsStorage } from "./settings-storage.ts";

import { CONTEST_SOLUTIONS, hostPattern } from "./judge-address.ts";
import { isRecord } from "./messages.ts";

/** Set by `wxt.config.ts`, and only in the test build: a stand in the role of a native site. */
declare const NATIVE_TEST_ORIGIN: string | undefined;

/** Sites that open in Better Judge from the start. A new one goes here and into the manifest. */
const NATIVE_SITES: readonly InstanceRef[] = [
  CONTEST_SOLUTIONS,
  ...(typeof NATIVE_TEST_ORIGIN === "undefined"
    ? []
    : [{ ...CONTEST_SOLUTIONS, origin: NATIVE_TEST_ORIGIN }]),
];
const NATIVE_PATTERNS = NATIVE_SITES.map((site) => hostPattern(site));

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
