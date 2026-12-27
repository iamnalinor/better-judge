import type { JudgeAddress } from "./judge-address.ts";

import { parseAppAddress } from "./app-address.ts";

export type BannerSetting = {
  readonly type: "setting";
  readonly key: "banner";
  readonly pattern: string;
  readonly isOn: boolean;
};
export type ExtensionMessage =
  | BannerSetting
  | { readonly type: "open-app"; readonly search: string };
export type ParsedMessage =
  | BannerSetting
  | { readonly type: "open-app"; readonly address: JudgeAddress };

export const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null;

/** Messages also come from content scripts, so the address is checked like any page input. */
export const parseMessage = (message: unknown): ParsedMessage | undefined => {
  if (!isRecord(message)) {
    return undefined;
  }
  const { type, key, pattern, isOn } = message;
  if (
    type === "setting" &&
    key === "banner" &&
    typeof pattern === "string" &&
    typeof isOn === "boolean"
  ) {
    return { type, key, pattern, isOn };
  }
  const search = message["search"];
  if (typeof search !== "string" || message["type"] !== "open-app") {
    return undefined;
  }
  const parsed = parseAppAddress(search);
  return parsed.kind === "ok" ? { type: "open-app", address: parsed.address } : undefined;
};
