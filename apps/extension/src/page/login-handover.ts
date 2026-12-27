import type { Credentials } from "@better-judge/contract";

import { isRecord } from "../domain/messages.ts";
import { createOnce } from "../storage/once.ts";

/** Each document of the inserted frame registers its own nonce. A reload replaces any
unclaimed reply, so only the first document can receive the login over the private channel. */
export const createHandover = (search: string, filled?: Credentials) => {
  const take = createOnce(filled);
  let pending: undefined | { nonce: string; value: Credentials | true };
  return {
    identify: (nonce: string) => {
      pending = { nonce, value: take() ?? true };
    },
    answer: (message: unknown): Credentials | true | undefined => {
      if (
        pending === undefined ||
        !isRecord(message) ||
        message["type"] !== "take-login" ||
        message["nonce"] !== pending.nonce ||
        message["search"] !== search
      ) {
        return undefined;
      }
      const { value } = pending;
      pending = undefined;
      return value;
    },
    discard: () => {
      pending = undefined;
      take();
    },
  };
};
