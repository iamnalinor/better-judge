import { parseContestId } from "./judge-address.ts";
import { isRecord } from "./messages.ts";

/**
What `app.html` tells the script on the judge page that shows it. The judge page can read these
messages, so they carry nothing but the title and the route.
*/
export type AppMessage =
  | { readonly type: "better-judge:failed" }
  | { readonly type: "better-judge:look"; readonly icon: string; readonly title: string }
  | { readonly type: "better-judge:ready" }
  | { readonly type: "better-judge:return" }
  | { readonly type: "better-judge:route"; readonly isNew: boolean; readonly route: string };

/** Scripts on the site share window.parent with us. Only allow navigation here, never privileged actions. */
export type PageMessage = { readonly type: "better-judge:go"; readonly route: string };

const routeParams = (route: string): URLSearchParams => new URLSearchParams(route.split("?", 2)[1]);

const hasSession = (params: URLSearchParams): boolean =>
  [...params.keys()].some((key) => /^(?:EJ)?SID$/iu.test(key));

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
  const [path, query] = mark.split("?", 2);
  const next = path === "#/login" ? new URLSearchParams(query).get("next") : null;
  const target = `#${next ?? ""}`;
  return isRoute(target) ? target : mark;
};

const isValidRoute = (route: unknown): route is string =>
  typeof route === "string" && isRoute(route);

export const parseAppMessage = (message: unknown): AppMessage | undefined => {
  if (!isRecord(message)) {
    return undefined;
  }
  const { icon, isNew, route, title, type } = message;
  switch (type) {
    case "better-judge:failed":
    case "better-judge:return":
    case "better-judge:ready": {
      return { type };
    }
    case "better-judge:look": {
      return typeof icon === "string" && typeof title === "string"
        ? { type, icon, title }
        : undefined;
    }
    case "better-judge:route": {
      return isValidRoute(route) ? { type, isNew: isNew === true, route } : undefined;
    }
    default: {
      return undefined;
    }
  }
};

export const parsePageMessage = (message: unknown): PageMessage | undefined =>
  isRecord(message) && message["type"] === "better-judge:go" && isValidRoute(message["route"])
    ? { type: "better-judge:go", route: message["route"] }
    : undefined;
