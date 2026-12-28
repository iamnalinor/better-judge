import type { InstanceRef } from "@better-judge/contract";

import { isInsecureUrl } from "@better-judge/transport-ext";

import { parseContestId, routeContestId } from "./app-route.ts";

export { parseContestId } from "./app-route.ts";

/** A judge and, when known, one of its contests. */
export type JudgeAddress = {
  readonly instance: InstanceRef;
  readonly contestId?: string;
};

export const isJudgeServer = (url: URL): boolean =>
  !url.hostname.includes("*") && ["http:", "https:"].includes(url.protocol) && !isInsecureUrl(url);

const MAX_ADDRESS_LENGTH = 2048;
export const isParticipantPath = (path: string): boolean =>
  /\/new-(?:client|register)(?:\.cgi)?$/u.test(path);
const CLIENT_PATH = /\/new-client(?:\.cgi)?$/u;

/** Accepts only a clean address of the participant program: no credentials, query or fragment. */
export const parseEntryUrl = (raw: string): InstanceRef | undefined => {
  const url = raw.length <= MAX_ADDRESS_LENGTH ? URL.parse(raw) : null;
  return url === null ||
    !["http:", "https:"].includes(url.protocol) ||
    url.hostname.includes("*") ||
    `${url.origin}${url.pathname}` !== url.href ||
    url.pathname.includes("//") ||
    !CLIENT_PATH.test(url.pathname)
    ? undefined
    : { origin: url.origin, entryPath: url.pathname };
};

/** Turns the address of a sister program, such as the jury's, into the participant one. */
const participantPath = (path: string): string =>
  path.replace(/\/new-(?:judge|master|register)(\.cgi)?$/u, "/new-client$1");

/** Match pattern for the host. Firefox rejects ports in patterns; one without a port covers all. */
export const hostPattern = ({ origin }: Pick<InstanceRef, "origin">): string => {
  const { hostname, protocol } = new URL(origin);
  return `${protocol}//${hostname}/*`;
};

export const judgeHost = ({ origin }: InstanceRef): string => new URL(origin).host;

export const judgeInstance = (url: URL): InstanceRef | undefined =>
  parseEntryUrl(`${url.origin}${participantPath(url.pathname)}`);

export type ParticipantPage = { readonly address: JudgeAddress; readonly url: string };
export type AddressProblem = "contest" | "path" | "scheme";

const participantNumbers = (url: URL): ReadonlySet<string> => {
  const numbers = url.searchParams.getAll("contest_id");
  const route = routeContestId(url.hash);
  if (route !== undefined) {
    return new Set([...numbers, route]);
  }
  return new Set(url.hash.startsWith("#/contests/") ? [""] : numbers);
};

/** Never forward credentials, the session, or unrelated parameters from a pasted link. */
export const parseParticipantPage = (
  raw: string,
): ParticipantPage | { readonly problem: AddressProblem } => {
  const text = raw.trim();
  const url = URL.parse(/^[a-z][a-z0-9+.-]*:\/\//iu.test(text) ? text : `https://${text}`);
  if (url === null || !["http:", "https:"].includes(url.protocol)) {
    return { problem: "scheme" };
  }
  const instance = judgeInstance(url);
  if (instance === undefined) {
    return { problem: "path" };
  }
  const numbers = participantNumbers(url);
  const [contestId] = numbers;
  if (numbers.size > 1 || (contestId !== undefined && parseContestId(contestId) === undefined)) {
    return { problem: "contest" };
  }
  const query = contestId === undefined ? "" : `?contest_id=${contestId}`;
  return {
    address: { instance, ...(contestId !== undefined && { contestId }) },
    url: `${instance.origin}${instance.entryPath}${query}`,
  };
};

export const participantPageUrl = (raw: string): string | undefined => {
  const result = parseParticipantPage(raw);
  return "problem" in result ? undefined : result.url;
};

export const CONTEST_SOLUTIONS: InstanceRef = {
  origin: "https://contest.solutions",
  entryPath: "/cgi-bin/new-client",
};
