import type { JudgeAddress } from "./judge-address.ts";

import { parseAppAddress } from "./app-address.ts";

export type BannerSetting = {
  readonly type: "setting";
  readonly key: "banner" | "auto-open";
  readonly pattern: string;
  readonly isOn: boolean;
};
export type ExtensionMessage =
  | BannerSetting
  | { readonly type: "open-app" | "auto-open"; readonly search: string };
export type ParsedMessage =
  | BannerSetting
  | { readonly type: "open-app" | "auto-open"; readonly address: JudgeAddress };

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
    (key === "banner" || key === "auto-open") &&
    typeof pattern === "string" &&
    typeof isOn === "boolean"
  ) {
    return { type, key, pattern, isOn };
  }
  const search = message["search"];
  if (typeof search !== "string" || (type !== "open-app" && type !== "auto-open")) {
    return undefined;
  }
  const parsed = parseAppAddress(search);
  return parsed.kind === "ok" ? { type, address: parsed.address } : undefined;
};
