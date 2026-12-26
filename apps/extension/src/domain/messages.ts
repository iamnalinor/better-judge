import type { JudgeAddress } from "./judge-address.ts";

import { parseAppAddress } from "./app-address.ts";

/**
`open-app` opens the contest in a new tab. `finish-connection` does the same for the connection the
user has just allowed, unless the background has already opened it.
*/
export type ExtensionMessage =
  | { readonly type: "finish-connection" }
  | { readonly type: "open-app"; readonly search: string };

export type ParsedMessage =
  | { readonly type: "finish-connection" }
  | { readonly type: "open-app"; readonly address: JudgeAddress };

export const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null;

/** Messages also come from content scripts, so the address is checked like any page input. */
export const parseMessage = (message: unknown): ParsedMessage | undefined => {
  if (!isRecord(message)) {
    return undefined;
  }
  if (message["type"] === "finish-connection") {
    return { type: "finish-connection" };
  }
  const search = message["search"];
  if (typeof search !== "string" || message["type"] !== "open-app") {
    return undefined;
  }
  const parsed = parseAppAddress(search);
  return parsed.kind === "ok" ? { type: "open-app", address: parsed.address } : undefined;
};
