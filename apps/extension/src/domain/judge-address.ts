import type { InstanceRef } from "@better-judge/contract";

/** A judge and, when known, one of its contests. */
export type JudgeAddress = {
  readonly instance: InstanceRef;
  readonly contestId?: string;
};

const MAX_ADDRESS_LENGTH = 2048;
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
export const participantPath = (path: string): string =>
  path.replace(/\/new-(?:judge|master|register)(\.cgi)?$/u, "/new-client$1");

/** eJudge contest numbers are positive integers. */
export const parseContestId = (raw: string): string | undefined =>
  /^[1-9]\d{0,8}$/u.test(raw) ? raw : undefined;

/** Match pattern for the host. Firefox rejects ports in patterns; one without a port covers all. */
export const hostPattern = ({ origin }: InstanceRef): string => {
  const { hostname, protocol } = new URL(origin);
  return `${protocol}//${hostname}/*`;
};

export const judgeHost = ({ origin }: InstanceRef): string => new URL(origin).host;

/**
Address of the participant page for a typed or copied one. The scheme can be missing. Everything but
the server and the contest is dropped, so a copied session identifier goes nowhere.
*/
export const participantPageUrl = (raw: string): string | undefined => {
  const text = raw.trim();
  const url = URL.parse(/^[a-z]+:\/\//iu.test(text) ? text : `https://${text}`);
  if (url === null) {
    return undefined;
  }
  const instance = parseEntryUrl(`${url.origin}${participantPath(url.pathname)}`);
  if (instance === undefined) {
    return undefined;
  }
  const contestId = parseContestId(url.searchParams.get("contest_id") ?? "");
  const query = contestId === undefined ? "" : `?contest_id=${contestId}`;
  return `${instance.origin}${instance.entryPath}${query}`;
};

export const CONTEST_SOLUTIONS: InstanceRef = {
  origin: "https://contest.solutions",
  entryPath: "/cgi-bin/new-client",
};
