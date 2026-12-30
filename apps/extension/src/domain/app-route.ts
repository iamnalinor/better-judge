/** eJudge contest numbers are positive integers. */
export const parseContestId = (raw: string): string | undefined =>
  /^[1-9]\d{0,8}$/u.test(raw) ? raw : undefined;

const contestPath = (path: string): string | undefined => {
  const match = /^#\/contests\/([1-9]\d{0,8})(.*)$/u.exec(path);
  const suffix = match?.[2] ?? "";
  return ["", "/standings", "/problem", "/questions", "/runs"].includes(suffix) ||
    /^\/problem\/(?!\.{1,2}$)[\w.-]+$/u.test(suffix) ||
    /^\/runs\/\d+$/u.test(suffix)
    ? match?.[1]
    : undefined;
};

const contestIdOf = (mark: string): string | undefined => {
  const index = mark.indexOf("?");
  const path = index === -1 ? mark : mark.slice(0, index);
  return index === -1 ||
    mark
      .slice(index + 1)
      .split("&")
      .every((pair) => /^(?:tab=(?:runs|subs)|(?:tab|page|run)=\d+)$/u.test(pair))
    ? contestPath(path)
    : undefined;
};

/** Only public screen parameters may cross the frame boundary or enter history. */
export const publicRoute = (mark: string): string | undefined => {
  if (mark === "#/" || mark === "#/login" || contestIdOf(mark) !== undefined) {
    return mark;
  }
  if (!mark.startsWith("#/login?")) {
    return undefined;
  }
  return loginRoute(mark.slice(8));
};

const loginRoute = (search: string): string | undefined => {
  const params = new URLSearchParams(search);
  const id = params.get("contestId");
  const next = params.get("next");
  if (
    params.size !== Number(id !== null) + Number(next !== null) ||
    (id !== null && parseContestId(id) === undefined)
  ) {
    return undefined;
  }
  if (next !== null) {
    const target = contestIdOf(`#${next}`);
    if (target === undefined || (id !== null && target !== id)) {
      return undefined;
    }
  }
  return params.size === 0 ? "#/login" : `#/login?${params.toString()}`;
};

/** In the tab, show the contest that the sign-in form leads to. */
export const visibleRoute = (mark: string): string => {
  const route = publicRoute(mark) ?? "#/";
  const next = route.startsWith("#/login?")
    ? new URLSearchParams(route.slice(8)).get("next")
    : null;
  return next === null ? route : `#${next}`;
};

export const routeContestId = (mark: string): string | undefined => {
  const route = visibleRoute(mark);
  return route.startsWith("#/login?")
    ? (new URLSearchParams(route.slice(8)).get("contestId") ?? undefined)
    : contestIdOf(route);
};
