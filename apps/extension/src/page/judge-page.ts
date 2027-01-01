import { redactDiagnosticSecrets } from "@better-judge/contract";

import type { SiteParticipant } from "../domain/filled-login.ts";

import { publicRoute, routeContestId } from "../domain/app-route.ts";
import {
  CONTEST_SOLUTIONS,
  isJudgeServer,
  type JudgeAddress,
  judgeInstance,
  parseContestId,
  participantPageUrl,
} from "../domain/judge-address.ts";
import { originalTitle } from "./page-cover.ts";

const NON_BREAKING_SPACE = "\u{00A0}";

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

export const hasJudgeMarkup = (page: Document, url = new URL(location.href)): boolean => {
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

const decodePercent = (text: string): string => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text.replaceAll(/%[0-7][0-9a-f]/giu, (hex) =>
      String.fromCodePoint(Number.parseInt(hex.slice(1), 16)),
    );
  }
};

const hasTitleSecret = (title: string): boolean => {
  const decoded = decodePercent(title);
  return (
    /https?:\/\//iu.test(title) ||
    /https?:\/\//iu.test(decoded) ||
    redactDiagnosticSecrets(title) !== title ||
    redactDiagnosticSecrets(decoded) !== decoded
  );
};

/** eJudge puts the contest name in the title, in brackets: `login [Name]: section`. */
const bracketedName = (title: string): string => {
  if (hasTitleSecret(title)) {
    return "";
  }
  const start = title.indexOf("[");
  const end = title.lastIndexOf("]");
  return start === -1 || end < start ? "" : title.slice(start + 1, end);
};

const contestName = (page: Document): string => bracketedName(originalTitle(page));
const participantFromHeader = (text: string, contest: string): string | undefined => {
  const clean = text.replaceAll(NON_BREAKING_SPACE, " ").trim();
  if (clean === "" || hasTitleSecret(clean)) {
    return undefined;
  }
  const suffix = contest === "" ? -1 : clean.lastIndexOf(` [${contest}]`);
  const boundary = suffix === -1 ? clean.indexOf("[") : suffix;
  if (boundary <= 0) {
    return undefined;
  }
  const name = clean.slice(0, boundary).trim();
  return name === "" ? undefined : name;
};

/** Participant identity shown on an already signed-in eJudge page, or authenticated-unknown if unreadable. */
export const pageParticipant = (
  page: Document,
  url = new URL(location.href),
): SiteParticipant | undefined => {
  if (hasLoginForm(page, 'input[type="hidden"][name="contest_id"]') || !hasJudgeMarkup(page, url)) {
    return undefined;
  }
  const contest = contestName(page);
  const phrase = page.querySelector(".main_phrase")?.textContent ?? "";
  const name =
    participantFromHeader(phrase, contest) ?? participantFromHeader(originalTitle(page), contest);
  return name === undefined
    ? { kind: "authenticated-unknown" }
    : { kind: "display-name", value: name };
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

const recall = (memory: Memory, entry: string, names: readonly string[]): string | undefined => {
  try {
    const seen = JSON.parse(memory.getItem(MEMORY_KEY) ?? "null") as null | Partial<Seen>;
    return seen?.entry === entry &&
      typeof seen.name === "string" &&
      seen.name !== "" &&
      names.includes(seen.name)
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

// Titles can be different translations of the same contest. Only a single unambiguous
// contest link under the active session can confirm an otherwise unknown spelling.
const confirmedContest = (numbers: ReadonlySet<string>): string | undefined => {
  if (numbers.size !== 1) {
    return undefined;
  }
  const [only = ""] = numbers;
  return parseContestId(only);
};

const CURRENT_CONTEST_ACTIONS = new Set([
  "2",
  "3",
  "4",
  "137",
  "138",
  "139",
  "140",
  "141",
  "142",
  "143",
]);

const isCurrentContestLink = (link: Element, target: URL): boolean =>
  link.closest(".prob_statement, .problem-statement, .clars, .message, article") === null &&
  (target.searchParams.has("locale_id") ||
    CURRENT_CONTEST_ACTIONS.has(target.searchParams.get("action") ?? ""));

const linkedContest = (page: Document, url: URL, entry: string): string | undefined => {
  const sid = url.searchParams.get("SID");
  if (sid === null || sid === "") {
    return undefined;
  }
  const numbers = new Set<string>();
  for (const link of page.querySelectorAll("a[href]")) {
    const target = URL.parse(link.getAttribute("href") ?? "", url);
    if (
      target === null ||
      target.origin + target.pathname !== entry ||
      target.searchParams.get("SID") !== sid ||
      !isCurrentContestLink(link, target)
    ) {
      continue;
    }
    for (const value of target.searchParams.getAll("contest_id")) {
      numbers.add(value);
    }
  }
  return confirmedContest(numbers);
};

type JudgePage = { readonly address: JudgeAddress; readonly name: string };

/**
Contest of the page itself. After sign-in eJudge's pages carry only the session and the contest name,
so the number seen on the sign-in page is kept for the tab and used while the name stays the same.
*/
const pageContestId = (
  page: Document,
  url: URL,
  {
    entry,
    memory,
    name,
  }: { readonly entry: string; readonly memory: Memory; readonly name: string },
): null | string | undefined => {
  const visible = visibleContestId(page, url);
  if (visible === null || name === "") {
    return visible;
  }
  if (visible === undefined) {
    const recalled = recall(memory, entry, [
      name,
      bracketedName(page.querySelector(".main_phrase")?.textContent ?? ""),
    ]);
    if (recalled !== undefined) {
      return recalled;
    }
    const linked = linkedContest(page, url, entry);
    if (linked !== undefined) {
      remember(memory, { contestId: linked, entry, name });
    }
    return linked;
  }
  remember(memory, { contestId: visible, entry, name });
  return visible;
};

/** A shared link can reach the participant program without a contest query. */
const isSharedLink = (page: Document, url: URL): boolean =>
  isJudgeServer(url) &&
  publicRoute(url.hash) !== undefined &&
  url.search === "" &&
  (url.origin + url.pathname === CONTEST_SOLUTIONS.origin + CONTEST_SOLUTIONS.entryPath ||
    /invalid contest|неверный (?:номер )?(?:контест|турнир)|ejudge/iu.test(
      page.title === "" ? page.documentElement.textContent : page.title,
    ));

const routedPage = (url: URL, instance: JudgeAddress["instance"], site?: JudgePage): JudgePage => {
  const contestId = routeContestId(url.hash);
  return {
    address: { instance, ...(contestId !== undefined && { contestId }) },
    name: site !== undefined && site.address.contestId === contestId ? site.name : "",
  };
};

/** A fragment on a site form cannot change the destination of the filled login. */
export const readJudgePage = (
  page: Document,
  href: string,
  memory: Memory,
): JudgePage | undefined => {
  const url = new URL(href);
  const instance = judgeInstance(url);
  if (instance === undefined || JURY_PATH.test(url.pathname)) {
    return undefined;
  }
  if (!hasJudgeMarkup(page, url)) {
    return isSharedLink(page, url) ? routedPage(url, instance) : undefined;
  }
  const name = contestName(page);
  const entry = instance.origin + instance.entryPath;
  const contestId = pageContestId(page, url, { entry, memory, name });
  return contestId === null
    ? undefined
    : { address: { instance, ...(contestId !== undefined && { contestId }) }, name };
};

export const readAppPage = (
  page: Document,
  href: string,
  memory: Memory,
): JudgePage | undefined => {
  const url = new URL(href);
  const instance = judgeInstance(url);
  return instance === undefined || JURY_PATH.test(url.pathname)
    ? undefined
    : routedPage(url, instance, readJudgePage(page, href, memory));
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
