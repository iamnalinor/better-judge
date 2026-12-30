import { providerError } from "@better-judge/contract";

import type { SessionPair } from "../client/ejudge-client.ts";

type Credentials = {
  readonly read: () => SessionPair;
  readonly clear: () => void;
};

/** The tokens of a session. After `clear` nothing can use them. */
export function credentials(initial: SessionPair): Credentials {
  let pair: SessionPair | undefined = initial;
  return {
    read: (): SessionPair => {
      if (pair === undefined) {
        throw providerError({ kind: "sessionExpired", retryable: false }, "session closed");
      }
      return pair;
    },
    clear: () => {
      pair = undefined;
    },
  };
}
