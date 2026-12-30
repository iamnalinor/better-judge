import type { Credentials } from "@better-judge/contract";

export type SiteParticipant =
  | { readonly kind: "authenticated-unknown" }
  | { readonly kind: "display-name"; readonly value: string }
  | { readonly kind: "login"; readonly value: string };

export type ParticipantHandover = { readonly participant: SiteParticipant };
export type LoginHandover = Credentials | ParticipantHandover;

const isObjectRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const parseFilledLogin = (value: unknown): Credentials | undefined =>
  isObjectRecord(value) &&
  typeof value["login"] === "string" &&
  typeof value["password"] === "string"
    ? { login: value["login"], password: value["password"] }
    : undefined;

const parseParticipantValue = (value: unknown): SiteParticipant | undefined => {
  if (!isObjectRecord(value)) {
    return undefined;
  }
  if (value["kind"] === "authenticated-unknown") {
    return { kind: "authenticated-unknown" };
  }
  if (
    (value["kind"] === "login" || value["kind"] === "display-name") &&
    typeof value["value"] === "string" &&
    value["value"].trim() !== ""
  ) {
    return { kind: value["kind"], value: value["value"] };
  }
  return undefined;
};

export const parseSiteParticipant = (value: unknown): ParticipantHandover | undefined => {
  if (!isObjectRecord(value)) {
    return undefined;
  }
  const participant = parseParticipantValue(value["participant"]);
  return participant === undefined ? undefined : { participant };
};

export const parseLoginHandover = (value: unknown): LoginHandover | undefined =>
  parseFilledLogin(value) ?? parseSiteParticipant(value);
