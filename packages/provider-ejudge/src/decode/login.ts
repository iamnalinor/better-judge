import { z } from "zod";

import type { UserIdentity } from "@better-judge/contract";

import type { SessionPair } from "../client/ejudge-client.ts";

import { decode, malformed } from "../client/validation.ts";

const token = z.string().regex(/^[\da-f]{16}$/u);
const pair = z.object({ SID: token, EJSID: token });
const identity = z.object({
  user_id: z.int().positive(),
  user_login: z.string(),
  user_name: z.string().optional(),
});
const login = pair.extend(identity.shape);
const contestLogin = login.extend({ contest_id: z.int().positive() });

export function useLoginAsDisplayName(user: UserIdentity): UserIdentity {
  return user.displayName === user.login ? user : { ...user, displayName: user.login };
}

export function decodePair(value: unknown): SessionPair {
  return decode(pair, value);
}

export function decodeLogin(
  value: unknown,
  contestId?: string,
): { pair: SessionPair; user: UserIdentity } {
  const result = decode(login, value);
  if (contestId !== undefined && String(decode(contestLogin, value).contest_id) !== contestId) {
    throw malformed();
  }
  const name = result.user_name?.trim() ?? "";
  return {
    pair: { SID: result.SID, EJSID: result.EJSID },
    user: {
      id: String(result.user_id),
      login: result.user_login,
      displayName: name === "" ? result.user_login : name,
    },
  };
}
