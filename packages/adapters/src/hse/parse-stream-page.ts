export type HseContest = { readonly contestId: string; readonly title: string };

export const textOf = (element: Element | null | undefined): string =>
  (element?.textContent ?? "").trim().replaceAll(/\s+/gu, " ");

export function participantContestId(link: Element, pageUrl: URL): null | string {
  const href = link.getAttribute("href");
  const url = href === null ? null : URL.parse(href, pageUrl);
  if (url?.origin !== pageUrl.origin || !url.pathname.endsWith("/new-client")) {
    return null;
  }
  const [contestId, duplicate] = url.searchParams.getAll("contest_id");
  return contestId !== undefined && duplicate === undefined && /^[1-9]\d*$/u.test(contestId)
    ? contestId
    : null;
}

export function parseStreamPage(document: Document, pageUrl: URL): readonly HseContest[] {
  const contests = new Map<string, Set<string>>();
  for (const link of document.querySelectorAll("a[href]")) {
    const contestId = participantContestId(link, pageUrl);
    if (contestId === null) {
      continue;
    }
    const title = textOf(link);
    const names = contests.get(contestId) ?? new Set<string>();
    if (title !== "") {
      names.add(title);
    }
    contests.set(contestId, names);
  }
  return [...contests].map(([contestId, names]) => ({
    contestId,
    title: names.size === 1 ? ([...names][0] ?? "") : "",
  }));
}
