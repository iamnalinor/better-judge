import { isRoute } from "../domain/frame-messages.ts";
import { parseContestId, parseEntryUrl } from "../domain/judge-address.ts";
import { RETURN_HASH } from "../domain/original-page.ts";

const STAY_KEY = "better-judge:stay";
/** Marks the entries of the tab history that show Better Judge. It outlives a reload. */
const APP_STATE = "better-judge";

type Memory = Pick<Storage, "getItem" | "setItem">;
type PageHistory = Pick<History, "pushState" | "replaceState" | "state">;

/** The user prefers the original site in this tab, so it no longer changes by itself. */
export const rememberStay = (memory: Memory): void => {
  try {
    memory.setItem(STAY_KEY, "1");
  } catch {
    // Without storage the choice lasts until the next page.
  }
};

/** The user has asked for Better Judge again. */
export const forgetStay = (memory: Pick<Storage, "removeItem">): void => {
  try {
    memory.removeItem(STAY_KEY);
  } catch {
    // Without storage nothing was remembered.
  }
};

const hasStayed = (memory: Memory): boolean => {
  try {
    return memory.getItem(STAY_KEY) !== null;
  } catch {
    return false;
  }
};

/**
Shows the route of the app in the address of the judge page. The parameters of the judge go away: the
route has the contest number.
*/
export const writeRoute = (history: PageHistory, address: string, isNew: boolean): void => {
  history[isNew ? "pushState" : "replaceState"](APP_STATE, "", address);
};

/** Gives the original page its own address back. */
export const clearRoute = (
  history: PageHistory,
  { pathname, search }: Pick<Location, "pathname" | "search">,
): void => {
  history.replaceState(null, "", `${pathname}${search}`);
};

const isContestAddress = ({ hash, origin, pathname, searchParams }: URL): boolean =>
  !searchParams.has("SID") &&
  parseEntryUrl(`${origin}${pathname}`) !== undefined &&
  (isRoute(hash) ||
    (hash === "" && parseContestId(searchParams.get("contest_id") ?? "") !== undefined));

/**
- `app`: this history entry has shown Better Judge before, and the page is being loaded again;
- `sign-in`: a sign-in page of a contest or an address with a route of the app, which opens in Better Judge where the user allows it;
- `site`: the original page.
*/
export type View = "app" | "sign-in" | "site";

type Visit = {
  readonly history: Pick<History, "state">;
  readonly href: string;
  readonly memory: Memory;
};

/**
Decides from the address alone, before the page has any content. The answer to a failed sign-in and
the pages after a successful one have no contest number in the address.
*/
export const chooseView = ({ history, href, memory }: Visit): View => {
  const url = new URL(href);
  const isApp = history.state === APP_STATE;
  // Whoever signs in on the site has chosen it: signing out there leads to a sign-in page again,
  // and it must not throw the user into Better Judge.
  if (url.hash === RETURN_HASH || (!isApp && url.searchParams.has("SID"))) {
    rememberStay(memory);
  }
  if (url.hash === RETURN_HASH || hasStayed(memory)) {
    return "site";
  }
  if (isApp) {
    return "app";
  }
  return isContestAddress(url) ? "sign-in" : "site";
};
