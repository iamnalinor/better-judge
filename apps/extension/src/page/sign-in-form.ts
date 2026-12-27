import type { Credentials } from "@better-judge/contract";

const isVisible = (input: HTMLInputElement): boolean => {
  const element: { checkVisibility?: (options: CheckVisibilityOptions) => boolean } = input;
  return (
    input.closest("[hidden]") === null &&
    (input.ownerDocument.defaultView === null ||
      (element.checkVisibility?.({ visibilityProperty: true }) ?? true))
  );
};

/** Ignore hidden controls and unrelated forms. Never guess between two sign-in forms. */
const readForm = (form: HTMLFormElement): Credentials | undefined => {
  if (
    form.method !== "post" ||
    form.querySelector('input[type="hidden"][name="contest_id"]') === null
  ) {
    return undefined;
  }
  const field = (selector: string) =>
    [...form.querySelectorAll<HTMLInputElement>(selector)].find((input) => isVisible(input));
  const password = field('input[type="password"][name="password"]');
  const login = field('input[name="login"]:not([type="hidden"])');
  return password === undefined ||
    login === undefined ||
    (login.value === "" && password.value === "")
    ? undefined
    : { login: login.value, password: password.value };
};

/** Only on a user's request. Chrome may show a password while still hiding it from scripts. */
export const readSignInForm = (page: Document): Credentials | undefined => {
  const forms = [...page.forms]
    .map((form) => readForm(form))
    .filter((value) => value !== undefined);
  return forms.length === 1 ? forms[0] : undefined;
};
