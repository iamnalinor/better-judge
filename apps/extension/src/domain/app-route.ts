import { parseContestId } from "./judge-address.ts";

const contestPath =
  /^#\/contests\/([1-9]\d{0,8})(?:\/(?:problem(?:\/[\w.-]+)?|runs(?:\/\d+)?|standings))?$/u;

const contestIdOf = (mark: string): string | undefined => {
  const index = mark.indexOf("?");
  const path = index === -1 ? mark : mark.slice(0, index);
  if (
    index !== -1 &&
    !mark
      .slice(index + 1)
      .split("&")
      .every((pair) => /^(?:tab=(?:runs|subs)|(?:tab|page|run)=\d+)$/u.test(pair))
  ) {
    return undefined;
  }
  return contestPath.exec(path)?.[1];
};

/** Only public screen parameters may cross the frame boundary or enter history. */
export const publicRoute = (mark: string): string | undefined => {
  if (mark === "#/" || mark === "#/login" || contestIdOf(mark) !== undefined) {
    return mark;
  }
  if (!mark.startsWith("#/login?")) {
    return undefined;
  }
  const params = new URLSearchParams(mark.slice(8));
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
