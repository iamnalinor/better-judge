import { passwordCredentialStore } from "@better-judge/auth";

import { parseFilledLogin } from "../domain/filled-login.ts";
import { isReplaced, pageState } from "./document-state.ts";

const isStale = (message: Readonly<Record<string, unknown>>): boolean =>
  !isReplaced() ||
  pageState.writer === undefined ||
  message["writer"] !== pageState.writer ||
  message["origin"] !== location.origin ||
  message["entryPath"] !== location.pathname ||
  !Object.is(globalThis, window.top);

/** This executes only in the isolated top-frame world. Never use DOM fields or window messaging. */
export const hasOfferedPassword = async (
  message: Readonly<Record<string, unknown>>,
): Promise<boolean> => {
  if (isStale(message)) {
    return false;
  }
  const credentials = parseFilledLogin(message);
  if (credentials === undefined || credentials.login === "" || credentials.password === "") {
    return false;
  }
  try {
    await passwordCredentialStore().store(credentials);
    return true;
  } catch {
    return false;
  }
};
