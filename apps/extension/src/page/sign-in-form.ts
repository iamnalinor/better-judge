import type { Credentials } from "@better-judge/contract";

import { type JudgeAddress, judgeInstance } from "../domain/judge-address.ts";

const isVisible = (input: HTMLInputElement): boolean => {
  const element: { checkVisibility?: (options: CheckVisibilityOptions) => boolean } = input;
  return (
    input.closest("[hidden]") === null &&
    (input.ownerDocument.defaultView === null ||
      (element.checkVisibility?.({ visibilityProperty: true, opacityProperty: true }) ?? true))
  );
};

const isMatchingDestination = (
  form: HTMLFormElement,
  page: Document,
  expected: JudgeAddress | undefined,
): boolean => {
  if (expected === undefined) {
    return true;
  }
  const rawAction = form.getAttribute("action");
  const target = URL.parse(rawAction === null || rawAction === "" ? page.URL : rawAction, page.URL);
  if (target === null) {
    return false;
  }
  const instance = judgeInstance(target);
  if (
    instance?.origin !== expected.instance.origin ||
    instance.entryPath !== expected.instance.entryPath
  ) {
    return false;
  }
  const actionContests = target.searchParams.getAll("contest_id");
  const hiddenContests = [
    ...form.querySelectorAll<HTMLInputElement>('input[type="hidden"][name="contest_id"]'),
  ].map((input) => input.value);
  return (
    expected.contestId === undefined ||
    (actionContests.every((value) => value === expected.contestId) &&
      hiddenContests.every((value) => value === expected.contestId))
  );
};

/** Ignore hidden controls and unrelated forms. Never guess between two sign-in forms. */
const readForm = (
  form: HTMLFormElement,
  page: Document,
  expected: JudgeAddress | undefined,
): Credentials | null | undefined => {
  if (
    form.method !== "post" ||
    form.querySelector('input[type="hidden"][name="contest_id"]') === null ||
    !isMatchingDestination(form, page, expected)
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
export const readSignInForm = (
  page: Document,
  expected?: JudgeAddress,
): Credentials | undefined => {
  const forms = [...page.forms]
    .map((form) => readForm(form, page, expected))
    .filter((value) => value !== undefined);
  const [pair] = forms;
  return pair !== undefined &&
    pair !== null &&
    forms.length === 1 &&
    (pair.login !== "" || pair.password !== "")
    ? pair
    : undefined;
};
