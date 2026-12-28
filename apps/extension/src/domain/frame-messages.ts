import { publicRoute } from "./app-route.ts";
import { isRecord } from "./messages.ts";

/**
What `app.html` tells the script on the judge page that shows it. The judge page can read these
messages, so they carry nothing but the title and the route.
*/
export type AppMessage =
  | { readonly type: "better-judge:failed" }
  | { readonly type: "better-judge:look"; readonly icon: string; readonly title: string }
  | { readonly type: "better-judge:ready" }
  | { readonly type: "better-judge:route"; readonly isNew: boolean; readonly route: string };

/** Scripts on the site share window.parent with us. Only allow navigation here, never privileged actions. */
export type PageMessage = { readonly type: "better-judge:go"; readonly route: string };

export const parseAppMessage = (message: unknown): AppMessage | undefined => {
  if (!isRecord(message)) {
    return undefined;
  }
  const { icon, isNew, route, title, type } = message;
  switch (type) {
    case "better-judge:failed":
    case "better-judge:ready": {
      return { type };
    }
    case "better-judge:look": {
      return typeof icon === "string" && typeof title === "string"
        ? { type, icon, title }
        : undefined;
    }
    case "better-judge:route": {
      const clean = typeof route === "string" ? publicRoute(route) : undefined;
      return clean === undefined ? undefined : { type, isNew: isNew === true, route: clean };
    }
    default: {
      return undefined;
    }
  }
};

export const parsePageMessage = (message: unknown): PageMessage | undefined => {
  if (
    !isRecord(message) ||
    message["type"] !== "better-judge:go" ||
    typeof message["route"] !== "string"
  ) {
    return undefined;
  }
  const route = publicRoute(message["route"]);
  return route === undefined ? undefined : { type: "better-judge:go", route };
};
