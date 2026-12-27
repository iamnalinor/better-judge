import type { Credentials } from "@better-judge/contract";

const isVisible = (input: HTMLInputElement): boolean => {
  const element: { checkVisibility?: (options: CheckVisibilityOptions) => boolean } = input;
  return (
    input.closest("[hidden]") === null &&
    (input.ownerDocument.defaultView === null ||
      (element.checkVisibility?.({ visibilityProperty: true, opacityProperty: true }) ?? true))
  );
};

/** Ignore hidden controls and unrelated forms. Never guess between two sign-in forms. */
const readForm = (form: HTMLFormElement): Credentials | null | undefined => {
  if (
    form.method !== "post" ||
    form.querySelector('input[type="hidden"][name="contest_id"]') === null
  ) {
    return undefined;
  }
  const field = (selector: string) =>
    [...form.querySelectorAll<HTMLInputElement>(selector)].filter((input) => isVisible(input));
  const passwords = field('input[type="password"][name="password"]');
  const logins = field('input[name="login"]:not([type="hidden"])');
  if (passwords.length > 1 || logins.length > 1) {
    return null;
  }
  const [password] = passwords;
  const [login] = logins;
  return password === undefined || login === undefined
    ? undefined
    : { login: login.value, password: password.value };
};

/** Only on a user's request. Chrome may show a password while still hiding it from scripts. */
export const readSignInForm = (page: Document): Credentials | undefined => {
  const forms = [...page.forms]
    .map((form) => readForm(form))
    .filter((value) => value !== undefined);
  const [pair] = forms;
  return pair !== undefined &&
    pair !== null &&
    forms.length === 1 &&
    (pair.login !== "" || pair.password !== "")
    ? pair
    : undefined;
};
