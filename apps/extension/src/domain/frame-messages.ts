import { isRecord } from "./messages.ts";

/**
What `app.html` tells the script on the judge page that shows it. The judge page can read these
messages, so they carry nothing but the title and the route.
*/
export type AppMessage =
  | { readonly type: "better-judge:look"; readonly icon: string; readonly title: string }
  | { readonly type: "better-judge:ready" }
  | { readonly type: "better-judge:return" }
  | { readonly type: "better-judge:route"; readonly isNew: boolean; readonly route: string };

/** The other way: the user has moved through the history of the tab. */
export type PageMessage = { readonly type: "better-judge:go"; readonly route: string };

/** Routes of the app start with a slash, unlike the anchors of an ordinary page. */
export const isRoute = (mark: string): boolean => /^#\/(?!\/)/u.test(mark);

export const parseAppMessage = (message: unknown): AppMessage | undefined => {
  if (!isRecord(message)) {
    return undefined;
  }
  const { icon, isNew, route, title, type } = message;
  switch (type) {
    case "better-judge:ready":
    case "better-judge:return": {
      return { type };
    }
    case "better-judge:look": {
      return typeof icon === "string" && typeof title === "string"
        ? { type, icon, title }
        : undefined;
    }
    case "better-judge:route": {
      return typeof route === "string" && isRoute(route)
        ? { type, isNew: isNew === true, route }
        : undefined;
    }
    default: {
      return undefined;
    }
  }
};

export const parsePageMessage = (message: unknown): PageMessage | undefined =>
  isRecord(message) &&
  message["type"] === "better-judge:go" &&
  typeof message["route"] === "string" &&
  isRoute(message["route"])
    ? { type: "better-judge:go", route: message["route"] }
    : undefined;
