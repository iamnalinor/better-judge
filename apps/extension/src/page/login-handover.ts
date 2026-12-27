import type { Credentials } from "@better-judge/contract";

import { isRecord } from "../domain/messages.ts";
import { createOnce } from "../storage/once.ts";

/** Each app generates its own id. Only the frame we inserted may register one.
The id is public. Only that app sends the same id through the private runtime channel. */
export const createHandover = (search: string, filled?: Credentials) => {
  // true confirms the inserted frame even when the form was empty.
  const take = createOnce<Credentials | true>(filled ?? true);
  let frameId: string | undefined;
  return {
    identify: (id: string) => {
      frameId ??= id;
    },
    answer: (message: unknown): Credentials | true | undefined =>
      frameId !== undefined &&
      isRecord(message) &&
      message["type"] === "take-login" &&
      message["nonce"] === frameId &&
      message["search"] === search
        ? take()
        : undefined,
    discard: () => {
      take();
    },
  };
};
