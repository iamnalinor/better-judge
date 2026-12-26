import { type JudgeAddress, parseContestId, parseEntryUrl } from "../domain/judge-address.ts";
import { RETURN_HASH } from "../domain/original-page.ts";
import { readJudgePage } from "./judge-page.ts";

const STAY_KEY = "better-judge:stay";

type Memory = Pick<Storage, "getItem" | "setItem">;

/** The user prefers the original site in this tab, so it no longer opens Better Judge by itself. */
export const rememberStay = (memory: Memory): void => {
  try {
    memory.setItem(STAY_KEY, "1");
  } catch {
    // Without storage only the mark in the address tells that the user has returned.
  }
};

const hasStayed = (memory: Memory): boolean => {
  try {
    return memory.getItem(STAY_KEY) !== null;
  } catch {
    return false;
  }
};

/** Remembers the return through the link in Better Judge. Its mark leaves the address after that. */
export const keepReturn = (
  { hash: mark, pathname, search }: Pick<Location, "hash" | "pathname" | "search">,
  history: Pick<History, "replaceState" | "state">,
  memory: Memory,
): void => {
  if (mark !== RETURN_HASH) {
    return;
  }
  rememberStay(memory);
  if (hasStayed(memory)) {
    history.replaceState(history.state, "", `${pathname}${search}`);
  }
};

type Visit = { readonly href: string; readonly navigation: NavigationTimingType | undefined };

/**
The contest to open instead of a sign-in page that the user has just come to, or nothing. The answer
to a failed sign-in and the pages after a successful one have no contest number in the address.
*/
export const readAutoOpenPage = (
  page: Document,
  { href, navigation }: Visit,
  memory: Memory,
): JudgeAddress | undefined => {
  const url = new URL(href);
  // Whoever signs in on the site or comes back to it has chosen it: signing out there leads to a
  // sign-in page again, and it must not throw the user into Better Judge.
  if (navigation === "back_forward" || url.searchParams.has("SID")) {
    rememberStay(memory);
  }
  const isSignIn =
    !url.href.endsWith(RETURN_HASH) &&
    parseEntryUrl(`${url.origin}${url.pathname}`) !== undefined &&
    parseContestId(url.searchParams.get("contest_id") ?? "") !== undefined &&
    page.querySelector('input[type="password"]') !== null;
  return isSignIn && !hasStayed(memory) ? readJudgePage(page, href, memory) : undefined;
};

/** Whether the user has typed something. Fields filled in by the browser do not count. */
export const isFormStarted = (page: Document, hasUserActed: boolean): boolean =>
  hasUserActed &&
  [...page.querySelectorAll<HTMLInputElement>('input[type="text"], input[type="password"]')].some(
    ({ defaultValue, value }) => value !== defaultValue,
  );
