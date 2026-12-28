import { publicRoute } from "../domain/app-route.ts";
import {
  isJudgeServer,
  judgeInstance,
  parseContestId,
  parseEntryUrl,
} from "../domain/judge-address.ts";
import { isRecord } from "../domain/messages.ts";
import { RECOVER_HASH, RETURN_HASH } from "../domain/original-page.ts";

const STAY_KEY = "better-judge:stay";
/** Marks the entries of the tab history that show Better Judge. It outlives a reload. */
export const APP_STATE = "better-judge";

export const isAppEntry = (state: unknown): boolean =>
  state === APP_STATE ||
  (isRecord(state) && state["app"] === APP_STATE && typeof state["opening"] === "string");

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

export const hasStayed = (memory: Memory): boolean => {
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
export const writeRoute = (
  history: PageHistory,
  address: string,
  {
    opening,
    isInitial = false,
    isNew = false,
  }: { opening: string; isInitial?: boolean; isNew?: boolean },
): void => {
  history[isNew ? "pushState" : "replaceState"](
    { app: APP_STATE, opening, initial: isInitial },
    "",
    address,
  );
};

const isContestAddress = ({ hash, searchParams }: URL): boolean =>
  !searchParams.has("SID") &&
  (publicRoute(hash) !== undefined ||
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
  if (
    !isJudgeServer(url) ||
    judgeInstance(url) === undefined ||
    [RETURN_HASH, RECOVER_HASH].includes(url.hash) ||
    hasStayed(memory)
  ) {
    return "site";
  }
  const isClient = parseEntryUrl(url.origin + url.pathname) !== undefined;
  if (isAppEntry(history.state) && (isClient || /\/new-register(?:\.cgi)?$/u.test(url.pathname))) {
    return "app";
  }
  return isClient && isContestAddress(url) ? "sign-in" : "site";
};

/** The mark in the address serves one load. A copied link must not carry it. */
export const clearReturnMark = (url: URL): void => {
  if (
    (url.hash !== RETURN_HASH && url.hash !== RECOVER_HASH) ||
    (url.pathname !== "/" && parseEntryUrl(`${url.origin}${url.pathname}`) === undefined)
  ) {
    return;
  }
  const id = parseContestId(url.searchParams.get("contest_id") ?? "");
  const nextState: unknown = isAppEntry(history.state) ? null : history.state;
  history.replaceState(nextState, "", url.pathname + (id === undefined ? "" : `?contest_id=${id}`));
};

/** Only a confirmed participant document can record a preference for the original site. */
export const noteSiteVisit = (url: URL, memory: Memory): void => {
  if (parseEntryUrl(`${url.origin}${url.pathname}`) === undefined) {
    return;
  }
  clearReturnMark(url);
  const isReturn = url.hash === RETURN_HASH;
  if (url.hash === RECOVER_HASH || (!isReturn && !url.searchParams.has("SID"))) {
    return;
  }
  rememberStay(memory);
};
