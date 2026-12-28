import type { IntentStorage } from "../storage/connection-intent.ts";
import type { OpenTabsApi } from "./open-tabs.ts";

/** Session storage survives worker suspension. Only a tab ID and a random attempt ID are needed. */
const isPresent = async (tabs: OpenTabsApi["tabs"], owner: unknown): Promise<boolean> => {
  if (typeof owner !== "number") {
    throw new TypeError("Invalid owner");
  }
  const open = await tabs.query({});
  return open.some((tab) => tab.id === owner && tab.discarded !== true);
};

export const hasQuestionOwner = async (
  { storage: { session }, tabs }: IntentStorage & Pick<OpenTabsApi, "tabs">,
  {
    attempt,
    operation,
  }: { readonly attempt: string; readonly operation: "check" | "claim" | "release" },
  tabId: number | undefined,
): Promise<boolean> => {
  if (tabId === undefined) {
    throw new Error("Missing sender tab");
  }
  const key = `question-owner:${attempt}`;
  if (operation === "claim") {
    await session.set({ [key]: tabId });
    return true;
  }
  const items = await session.get(null);
  const owner = items[key];
  if (operation === "release") {
    if (owner === tabId) {
      await session.remove(key);
    }
    return owner === tabId;
  }
  return owner !== undefined && (await isPresent(tabs, owner));
};
