import type { Locale } from "@better-judge/contract";

import { isLocale } from "@better-judge/app-shell";

import type { LoginHandover } from "./filled-login.ts";

import { type AccessMode, isAccessMode } from "./access-mode.ts";
import { parseAppAddress } from "./app-address.ts";
import { isJudgeServer, type JudgeAddress } from "./judge-address.ts";

export type PageSettings = {
  readonly locale: "en" | "ru";
  readonly isAutoOpen: boolean;
  readonly isBannerHidden: boolean;
};

export type AccountWriteResult =
  | { readonly account: null | string; readonly ok: false; readonly reason: "conflict" }
  | { readonly ok: false; readonly reason: "denied" }
  | { readonly ok: true };

export type Answer =
  | AccountWriteResult
  | boolean
  | LoginHandover
  | PageSettings
  | { readonly account: null | string }
  | { readonly error: string };
/**
`finish-connection` opens the contest for the connection
the user has just allowed, unless the background has already done it.

The rest comes from `app.html` inside a page of the judge: `embed` asks whether it may work there,
`take-login` requests the filled form once. Other requests check access and install connection rules in the background.
*/
export type ExtensionMessage =
  | {
      readonly type: "access-mode";
      readonly mode: AccessMode;
      readonly addedOrigins?: readonly string[];
    }
  | { readonly type: "account-read" }
  | {
      readonly type: "account-write";
      readonly previous: null | string;
      readonly value: null | string;
    }
  | {
      readonly type: "app-write";
      /** Write only over this stored value. The reply is `false` when it has changed. */
      readonly expected?: { readonly value: null | string };
      readonly writer: string;
      readonly name: string;
      readonly value: null | string;
    }
  | { readonly type: "embed"; readonly search: string }
  | { readonly type: "finish-connection"; readonly requestId: string }
  | { readonly type: "first-sign-in"; readonly pattern: string }
  | { readonly type: "flush-app"; readonly tabId: number; readonly writer?: string }
  | { readonly type: "has-access"; readonly origins: string[] }
  | { readonly type: "interface-language"; readonly locale: Locale }
  | {
      readonly type: "question-owner";
      readonly attempt: string;
      readonly operation: "check" | "claim" | "release";
      readonly writer: string;
    }
  | {
      readonly type: "setting";
      readonly key: "auto-open" | "banner";
      readonly pattern: string;
      readonly isOn: boolean;
    }
  | { readonly type: "take-login"; readonly search: string; readonly nonce: string }
  | { readonly type: "update-rules"; readonly origin: string };

export type ParsedMessage =
  | Exclude<ExtensionMessage, { readonly type: "embed" | "take-login" }>
  | { readonly type: "embed"; readonly address: JudgeAddress }
  | { readonly type: "take-login"; readonly address: JudgeAddress; readonly nonce: string };

export const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

type Fields = Readonly<Record<string, unknown>>;

const parseTarget = (search: unknown): JudgeAddress | undefined => {
  const parsed = typeof search === "string" ? parseAppAddress(search) : undefined;
  return parsed?.kind === "ok" && isJudgeServer(new URL(parsed.address.instance.origin))
    ? parsed.address
    : undefined;
};

const isExpected = (value: unknown): value is { readonly value: null | string } =>
  isRecord(value) && (value["value"] === null || typeof value["value"] === "string");

const isOwnerOperation = (value: unknown): value is "check" | "claim" | "release" =>
  typeof value === "string" && ["claim", "release", "check"].includes(value);

const parsers = {
  "account-read": () => ({ type: "account-read" }),
  "account-write": ({ previous, value }: Fields) =>
    (previous === null || typeof previous === "string") &&
    (value === null || typeof value === "string")
      ? { type: "account-write", previous, value }
      : undefined,
  "question-owner": ({ attempt, operation, writer }: Fields) =>
    typeof attempt === "string" &&
    attempt !== "" &&
    typeof writer === "string" &&
    writer !== "" &&
    isOwnerOperation(operation)
      ? { type: "question-owner", attempt, operation, writer }
      : undefined,
  "access-mode": ({ addedOrigins, mode }: Fields) =>
    isAccessMode(mode) &&
    (addedOrigins === undefined ||
      (Array.isArray(addedOrigins) && addedOrigins.every((item) => typeof item === "string")))
      ? {
          type: "access-mode",
          mode,
          ...(addedOrigins !== undefined && { addedOrigins }),
        }
      : undefined,
  "flush-app": ({ tabId, writer }: Fields) =>
    typeof tabId === "number" && (writer === undefined || typeof writer === "string")
      ? { type: "flush-app", tabId, ...(writer !== undefined && { writer }) }
      : undefined,
  "app-write": ({ expected, name, value, writer }: Fields) =>
    typeof writer === "string" &&
    writer !== "" &&
    typeof name === "string" &&
    (typeof value === "string" || value === null) &&
    (expected === undefined || isExpected(expected))
      ? { type: "app-write", name, value, writer, ...(expected !== undefined && { expected }) }
      : undefined,
  embed: ({ search }: Fields) => {
    const address = parseTarget(search);
    return address === undefined ? undefined : { type: "embed", address };
  },
  "take-login": ({ search, nonce }: Fields) => {
    const address = parseTarget(search);
    return address === undefined || typeof nonce !== "string" || nonce === ""
      ? undefined
      : { type: "take-login", address, nonce };
  },
  "first-sign-in": ({ pattern }: Fields) =>
    typeof pattern === "string" ? { type: "first-sign-in", pattern } : undefined,
  "finish-connection": ({ requestId }: Fields) =>
    typeof requestId === "string" ? { type: "finish-connection", requestId } : undefined,
  "has-access": ({ origins }: Fields) =>
    Array.isArray(origins) ? { type: "has-access", origins: origins.map(String) } : undefined,
  "interface-language": ({ locale }: Fields) =>
    isLocale(locale) ? { type: "interface-language", locale } : undefined,
  setting: ({ key, pattern, isOn }: Fields) =>
    typeof pattern === "string" &&
    typeof isOn === "boolean" &&
    (key === "auto-open" || key === "banner")
      ? { type: "setting", key, pattern, isOn }
      : undefined,
  "update-rules": ({ origin }: Fields) => {
    const url = typeof origin === "string" ? URL.parse(origin) : null;
    return url !== null && url.origin === origin && isJudgeServer(url)
      ? { type: "update-rules", origin: url.origin }
      : undefined;
  },
} satisfies Record<ExtensionMessage["type"], (fields: Fields) => ParsedMessage | undefined>;

const isKnownType = (type: unknown): type is keyof typeof parsers =>
  typeof type === "string" && Object.hasOwn(parsers, type);

/** The sender has been checked by now: only pages of the extension may send messages. */
export const parseMessage = (message: unknown): ParsedMessage | undefined =>
  isRecord(message) && isKnownType(message["type"]) ? parsers[message["type"]](message) : undefined;

/**
Goes to the script on a judge page and is answered with the login once. A page cannot send or read
messages of the extension, unlike those between windows.
*/
export const isTakeLoginMessage = (message: unknown): boolean =>
  isRecord(message) && message["type"] === "take-login";
