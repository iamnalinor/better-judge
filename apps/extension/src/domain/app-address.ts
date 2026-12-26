import type { InstanceRef } from "@better-judge/contract";

import {
  CONTEST_SOLUTIONS,
  type JudgeAddress,
  parseContestId,
  parseEntryUrl,
} from "./judge-address.ts";

export type ParsedAppAddress =
  | { readonly kind: "invalid"; readonly parameter: "contest" | "server" }
  | { readonly kind: "ok"; readonly address: JudgeAddress };

const parseServer = (servers: readonly string[]): InstanceRef | undefined => {
  if (servers.length === 0) {
    return CONTEST_SOLUTIONS;
  }
  return servers.length === 1 ? parseEntryUrl(servers.join("")) : undefined;
};

/** Reads the query of `app.html`. A repeated parameter is ambiguous, so it is refused. */
export const parseAppAddress = (search: string): ParsedAppAddress => {
  const params = new URLSearchParams(search);
  const contests = params.getAll("contest");
  const instance = parseServer(params.getAll("server"));
  if (instance === undefined) {
    return { kind: "invalid", parameter: "server" };
  }
  if (contests.length === 0) {
    return { kind: "ok", address: { instance } };
  }
  const contestId = contests.length === 1 ? parseContestId(contests.join("")) : undefined;
  return contestId === undefined
    ? { kind: "invalid", parameter: "contest" }
    : { kind: "ok", address: { instance, contestId } };
};

/** Query of `app.html` for the address. It never carries anything but the server and contest. */
export const appSearch = ({ contestId, instance }: JudgeAddress): string =>
  [
    `?server=${encodeURIComponent(instance.origin + instance.entryPath)}`
      .replaceAll("%3A", ":")
      .replaceAll("%2F", "/"),
    ...(contestId === undefined ? [] : [`contest=${contestId}`]),
  ].join("&");
