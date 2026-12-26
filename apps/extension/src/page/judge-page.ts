import {
  type JudgeAddress,
  judgeInstance,
  parseContestId,
  participantPageUrl,
} from "../domain/judge-address.ts";
import { APP_TAG } from "./replace-page.ts";

const MEMORY_KEY = "better-judge:contest";
const CONTEST_FIELD = 'input[name="contest_id"]';

const hasLoginForm = (page: Document, field: string): boolean =>
  [...page.forms].some(
    (form) =>
      form.method === "post" &&
      form.querySelector(field) !== null &&
      form.querySelector('input[name="login"]') !== null &&
      form.querySelector('input[type="password"][name="password"]') !== null,
  );

const hasJudgeMarkup = (page: Document, url: URL): boolean => {
  const hasLogin = hasLoginForm(page, 'input[type="hidden"][name="contest_id"]');
  if (hasLogin) {
    return true;
  }
  const hasMenu = [...page.querySelectorAll("a[href]")].some((link) => {
    const target = URL.parse(link.getAttribute("href") ?? "", url);
    return (
      target?.origin === url.origin &&
      target.pathname === url.pathname &&
      target.searchParams.has("SID") &&
      target.searchParams.has("action")
    );
  });
  return (
    hasMenu &&
    [...page.querySelectorAll("link[href], script[src]")].some((resource) => {
      const path = resource.getAttribute("href") ?? resource.getAttribute("src") ?? "";
      return /\/unpriv(?:3?\.css|\.js)$/u.test(URL.parse(path, url)?.pathname ?? "");
    })
  );
};

const JURY_PATH = /\/new-(?:judge|master)(?:\.cgi)?$/u;
const hasJuryMarkup = (page: Document, url: URL): boolean =>
  hasLoginForm(page, CONTEST_FIELD) ||
  [...page.querySelectorAll("a[href]")].some((link) => {
    const target = URL.parse(link.getAttribute("href") ?? "", url);
    return (
      target?.origin === url.origin &&
      JURY_PATH.test(target.pathname) &&
      target.searchParams.has("SID") &&
      target.searchParams.has("action")
    );
  });

type Memory = Pick<Storage, "getItem" | "setItem">;
type Seen = { readonly contestId: string; readonly entry: string; readonly name: string };

/** eJudge puts the contest name in the title, in brackets: `login [Name]: section`. */
export const contestName = (page: Document): string => {
  // Better Judge changes the title of the page that it covers.
  const title = page.querySelector<HTMLElement>(APP_TAG)?.dataset["title"] ?? page.title;
  const start = title.indexOf("[");
  const end = title.lastIndexOf("]");
  return start === -1 || end < start ? "" : title.slice(start + 1, end);
};

/** Null means malformed or contradictory evidence, undefined means no number is visible. */
const visibleContestId = (page: Document, url: URL): null | string | undefined => {
  const fields = page.querySelectorAll<HTMLInputElement>(CONTEST_FIELD);
  const values = new Set([
    ...url.searchParams.getAll("contest_id"),
    ...[...fields].map((field) => field.value),
  ]);
  if (values.size === 0) {
    return undefined;
  }
  const [value = ""] = values;
  return values.size === 1 ? (parseContestId(value) ?? null) : null;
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
stays the same. The session identifier in the page address is never stored or copied.
*/
export const readJudgePage = (
  page: Document,
  href: string,
  memory: Memory,
): JudgeAddress | undefined => {
  const url = new URL(href);
  const instance = judgeInstance(url);
  if (instance === undefined || JURY_PATH.test(url.pathname) || !hasJudgeMarkup(page, url)) {
    return undefined;
  }
  const entry = `${instance.origin}${instance.entryPath}`;
  const name = contestName(page);
  const visible = visibleContestId(page, url);
  if (visible === null) {
    return undefined;
  }
  if (visible !== undefined && name !== "") {
    remember(memory, { contestId: visible, entry, name });
  }
  const contestId = visible ?? (name === "" ? undefined : recall(memory, entry, name));
  return { instance, ...(contestId !== undefined && { contestId }) };
};

/** Recognizes a jury page of eJudge and returns the participant page of the same contest. */
export const readJuryPage = (page: Document, href: string): string | undefined => {
  const url = new URL(href);
  if (!JURY_PATH.test(url.pathname) || !hasJuryMarkup(page, url)) {
    return undefined;
  }
  const contestId = visibleContestId(page, url);
  if (contestId === null) {
    return undefined;
  }
  const query = contestId === undefined ? "" : `?contest_id=${contestId}`;
  return participantPageUrl(`${url.origin}${url.pathname}${query}`);
};
