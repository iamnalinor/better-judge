import { parseContestId } from "./judge-address.ts";

const routeParams = (route: string): URLSearchParams => {
  const index = route.indexOf("?");
  return new URLSearchParams(index === -1 ? "" : route.slice(index + 1));
};

/** Firefox does not let a content script iterate over `params.keys()`, only over `params` itself. */
const hasSession = (params: URLSearchParams): boolean =>
  [...params].some(([key]) => /^(?:EJ)?SID$/iu.test(key));

/** A route can also be the encoded destination of a sign-in. Neither may carry a session. */
export const isRoute = (mark: string): boolean => {
  if (!/^#\/(?!\/)/u.test(mark)) {
    return false;
  }
  const params = routeParams(mark);
  return (
    !hasSession(params) && params.getAll("next").every((next) => !hasSession(routeParams(next)))
  );
};

/** Contest that a route of the app belongs to. */
export const routeContestId = (mark: string): string | undefined =>
  parseContestId(/^#\/contests\/(\d+)(?=[/?]|$)/u.exec(mark)?.[1] ?? "");

/**
Route for the address of the tab. The sign-in form gives way to the screen that it leads to: without
a session that screen asks to sign in anyway.
*/
export const visibleRoute = (mark: string): string => {
  if (!isRoute(mark)) {
    return "#/";
  }
  const next = mark.startsWith("#/login?") ? routeParams(mark).get("next") : null;
  const target = `#${next ?? ""}`;
  return isRoute(target) ? target : mark;
};
