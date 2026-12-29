import { publicRoute } from "./app-route.ts";
import { isRecord } from "./messages.ts";

/**
What `app.html` tells the script on the judge page that shows it. The judge page can read these
messages, so they carry nothing but the title and the route.
*/
export type AppMessage =
  | { readonly type: "better-judge:failed" }
  /** Answers `may-leave`. */
  | { readonly type: "better-judge:leave"; readonly isSaved: boolean }
  | {
      readonly type: "better-judge:look";
      readonly icon: string;
      readonly title: string;
      readonly lang: "en" | "ru";
    }
  | { readonly type: "better-judge:ready" }
  | { readonly type: "better-judge:route"; readonly isNew: boolean; readonly route: string };

/** Scripts on the site share window.parent with us. Only allow navigation here, never privileged actions. */
export type PageMessage =
  | { readonly type: "better-judge:go"; readonly route: string }
  | { readonly type: "better-judge:may-leave" };

const frameLanguage = (value: unknown) => (value === "ru" ? "ru" : "en");
const cleanRoute = (route: unknown): string | undefined =>
  typeof route === "string" ? publicRoute(route) : undefined;

export const parseAppMessage = (message: unknown): AppMessage | undefined => {
  if (!isRecord(message)) {
    return undefined;
  }
  const { icon, isNew, title, type } = message;
  switch (type) {
    case "better-judge:failed":
    case "better-judge:ready": {
      return { type };
    }
    case "better-judge:leave": {
      return { type, isSaved: message["isSaved"] === true };
    }
    case "better-judge:look": {
      return typeof icon === "string" && typeof title === "string"
        ? { type, icon, title, lang: frameLanguage(message["lang"]) }
        : undefined;
    }
    case "better-judge:route": {
      const clean = cleanRoute(message["route"]);
      return clean === undefined ? undefined : { type, isNew: isNew === true, route: clean };
    }
    default: {
      return undefined;
    }
  }
};

export const parsePageMessage = (message: unknown): PageMessage | undefined => {
  if (!isRecord(message)) {
    return undefined;
  }
  if (message["type"] === "better-judge:may-leave") {
    return { type: message["type"] };
  }
  const route = message["type"] === "better-judge:go" ? cleanRoute(message["route"]) : undefined;
  return route === undefined ? undefined : { type: "better-judge:go", route };
};
