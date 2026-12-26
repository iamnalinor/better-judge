import type { Credentials } from "@better-judge/contract";

/**
Reads what is typed or filled by the browser into the sign-in form of the judge. Chrome shows a
saved password at once but gives it to scripts only after the user has pressed something, so this
works in answer to a press and not before it.
*/
export const readSignInForm = (page: Document): Credentials | undefined => {
  // The form for changing the password has other names.
  const password = page.querySelector<HTMLInputElement>('input[type="password"][name="password"]');
  const login = password?.closest("form")?.querySelector<HTMLInputElement>('input[name="login"]');
  if (password === null || login === null || login === undefined) {
    return undefined;
  }
  const filled = { login: login.value, password: password.value };
  return filled.login === "" && filled.password === "" ? undefined : filled;
};
