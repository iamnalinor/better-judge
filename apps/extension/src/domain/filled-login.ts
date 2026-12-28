import type { Credentials } from "@better-judge/contract";

export type SiteParticipant = { readonly siteUser: string };
export type LoginHandover = Credentials | SiteParticipant;

const isObjectRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const parseFilledLogin = (value: unknown): Credentials | undefined =>
  isObjectRecord(value) &&
  typeof value["login"] === "string" &&
  typeof value["password"] === "string"
    ? { login: value["login"], password: value["password"] }
    : undefined;

export const parseSiteParticipant = (value: unknown): SiteParticipant | undefined =>
  isObjectRecord(value) && typeof value["siteUser"] === "string" && value["siteUser"].trim() !== ""
    ? { siteUser: value["siteUser"] }
    : undefined;

export const parseLoginHandover = (value: unknown): LoginHandover | undefined =>
  parseFilledLogin(value) ?? parseSiteParticipant(value);
