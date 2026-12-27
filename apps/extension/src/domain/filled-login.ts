import type { Credentials } from "@better-judge/contract";

import { isRecord } from "./messages.ts";

export const parseFilledLogin = (value: unknown): Credentials | undefined =>
  isRecord(value) && typeof value["login"] === "string" && typeof value["password"] === "string"
    ? { login: value["login"], password: value["password"] }
    : undefined;
