import {
  type JudgeAddress,
  parseContestId,
  parseEntryUrl,
  participantPageUrl,
  participantPath,
} from "../domain/judge-address.ts";

const MEMORY_KEY = "better-judge:contest";
const JUDGE_MARKUP =
  'input[name="contest_id"], a[href*="/new-client?SID="], a[href*="/new-client.cgi?SID="]';

const JURY_PATH = /\/new-(?:judge|master)(?:\.cgi)?$/u;
const JURY_MARKUP = 'input[name="contest_id"], a[href*="/new-"][href*="?SID="]';

type Memory = Pick<Storage, "getItem" | "setItem">;
type Seen = { readonly contestId: string; readonly entry: string; readonly name: string };

/** eJudge puts the contest name in brackets: `login [Name]: section`. */
export const contestName = (title: string): string => {
  const start = title.indexOf("[");
  const end = title.lastIndexOf("]");
  return start === -1 || end < start ? "" : title.slice(start + 1, end);
};

const visibleContestId = (page: Document, url: URL): string | undefined => {
  const field = page.querySelector<HTMLInputElement>('input[name="contest_id"]')?.value;
  return parseContestId(url.searchParams.get("contest_id") ?? field ?? "");
};

const recall = (memory: Memory, entry: string, name: string): string | undefined => {
  try {
    const seen = JSON.parse(memory.getItem(MEMORY_KEY) ?? "null") as null | Partial<Seen>;
    return seen?.entry === entry && seen.name === name
      ? parseContestId(String(seen.contestId))
      : undefined;
  } catch {
    return undefined;
  }
};

const remember = (memory: Memory, seen: Seen): void => {
  try {
    memory.setItem(MEMORY_KEY, JSON.stringify(seen));
  } catch {
    // Without storage only pages that show the contest number are recognized completely.
  }
};

/**
Recognizes a participant page of eJudge. After sign-in its pages carry only the session and the
contest name, so the number seen on the sign-in page is kept for the tab and used while the name
stays the same. The session identifier in the page address is never read or copied.
*/
export const readJudgePage = (
  page: Document,
  href: string,
  memory: Memory,
): JudgeAddress | undefined => {
  const url = new URL(href);
  const instance = JURY_PATH.test(url.pathname)
    ? undefined
    : parseEntryUrl(`${url.origin}${participantPath(url.pathname)}`);
  if (instance === undefined || page.querySelector(JUDGE_MARKUP) === null) {
    return undefined;
  }
  const entry = `${instance.origin}${instance.entryPath}`;
  const name = contestName(page.title);
  const visible = visibleContestId(page, url);
  if (visible !== undefined && name !== "") {
    remember(memory, { contestId: visible, entry, name });
  }
  const contestId = visible ?? (name === "" ? undefined : recall(memory, entry, name));
  return { instance, ...(contestId !== undefined && { contestId }) };
};

/** Recognizes a jury page of eJudge and returns the participant page of the same contest. */
export const readJuryPage = (page: Document, href: string): string | undefined => {
  const url = new URL(href);
  if (!JURY_PATH.test(url.pathname) || page.querySelector(JURY_MARKUP) === null) {
    return undefined;
  }
  const contestId = visibleContestId(page, url);
  const query = contestId === undefined ? "" : `?contest_id=${contestId}`;
  return participantPageUrl(`${url.origin}${url.pathname}${query}`);
};
