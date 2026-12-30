import type { LoginHandover, ParticipantHandover } from "../domain/filled-login.ts";

import { isRecord } from "../domain/messages.ts";
import { createOnce } from "../storage/once.ts";

const participantForReload = (
  handover: LoginHandover | undefined,
): ParticipantHandover | undefined => {
  if (handover === undefined) {
    return undefined;
  }
  if ("login" in handover) {
    return handover.login.trim() === ""
      ? undefined
      : { participant: { kind: "login", value: handover.login } };
  }
  return handover;
};

/** Each document of the inserted frame registers its own nonce. A reload replaces any
unclaimed reply, so only the first document can receive the handover over the private channel. */
export const createHandover = (search: string, handover?: LoginHandover) => {
  const participant = participantForReload(handover) ?? true;
  const take = createOnce(handover);
  let pending: undefined | { nonce: string; value: LoginHandover | true };
  return {
    identify: (nonce: string) => {
      pending = { nonce, value: take() ?? participant };
    },
    answer: (message: unknown): LoginHandover | true | undefined => {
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
