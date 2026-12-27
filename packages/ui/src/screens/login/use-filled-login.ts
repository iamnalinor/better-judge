import { useEffect } from "react";

import type { Credentials } from "@better-judge/contract";

import type { LoginFormState } from "./use-login-form.ts";

/** Puts a login from the host into the empty form. The values go into the fields and nowhere else. */
export const useFilledLogin = (
  { loginRef, passwordRef, syncFields }: LoginFormState,
  takeFilled: (() => Credentials | undefined) | undefined,
): void => {
  useEffect(() => {
    const filled = takeFilled?.();
    const login = loginRef.current;
    const password = passwordRef.current;
    if (
      filled === undefined ||
      login === null ||
      password === null ||
      login.value !== "" ||
      password.value !== ""
    ) {
      return;
    }
    login.value = filled.login;
    password.value = filled.password;
    syncFields();
  }, [loginRef, passwordRef, syncFields, takeFilled]);
};
