import type { JudgeAddress } from "./judge-address.ts";

import { parseAppAddress } from "./app-address.ts";

export type ExtensionMessage = { readonly type: "open-app"; readonly search: string };
export type ParsedMessage = { readonly type: "open-app"; readonly address: JudgeAddress };

export const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null;

/** Messages also come from content scripts, so the address is checked like any page input. */
export const parseMessage = (message: unknown): ParsedMessage | undefined => {
  if (!isRecord(message)) {
    return undefined;
  }
  const search = message["search"];
  if (typeof search !== "string" || message["type"] !== "open-app") {
    return undefined;
  }
  const parsed = parseAppAddress(search);
  return parsed.kind === "ok" ? { type: "open-app", address: parsed.address } : undefined;
};
