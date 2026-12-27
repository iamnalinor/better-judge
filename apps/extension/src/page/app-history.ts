import { publicRoute, routeContestId } from "../domain/app-route.ts";
import { parseContestId } from "../domain/judge-address.ts";
import { isRecord } from "../domain/messages.ts";
import { isAppEntry, writeRoute } from "./view.ts";

const cleanup: { afterReturn?: AbortController } = {};

const publicSite = (path: string, id: string | undefined, anchor = ""): string =>
  path + (id === undefined ? "" : `?contest_id=${id}`) + anchor;

/** The original state belongs only to the initial entry. Never retain the site's private URL. */
const rememberSite = (opening: string, lifetime?: AbortSignal) => {
  cleanup.afterReturn?.abort();
  const { pathname, hash, search } = location;
  const anchor = /^#[\w-]+$/u.test(hash) ? hash : "";
  const state: unknown = isAppEntry(history.state) ? null : history.state;
  const id = parseContestId(new URLSearchParams(search).get("contest_id") ?? "");
  const restore = (): void => {
    const entry: unknown = history.state;
    if (isRecord(entry) && entry["opening"] === opening) {
      const current = id ?? routeContestId(location.hash);
      if (entry["initial"] === true) {
        history.replaceState(state, "", publicSite(pathname, current, anchor));
      } else {
        history.replaceState(null, "", publicSite(location.pathname, routeContestId(location.hash) ?? id));
      }
    }
  };
  return (shouldRestore: boolean): void => {
    if (shouldRestore) {
      restore();
    }
    const afterReturn = new AbortController();
    cleanup.afterReturn = afterReturn;
    const signal = lifetime === undefined ? afterReturn.signal : AbortSignal.any([lifetime,afterReturn.signal]);
    globalThis.addEventListener("popstate", restore, { signal });
  };
};

export const startHistory = (
  src: string,
  signal: AbortSignal,
  onExit: () => void,
  lifetime?: AbortSignal,
) => {
  const opening = crypto.randomUUID();
  const restore = rememberSite(opening, lifetime);
  const target = new URL(src);
  const id = parseContestId(target.searchParams.get("contest") ?? "");
  const path = location.pathname.replace(/\/new-register(\.cgi)?$/u, "/new-client$1");
  let last = publicRoute(target.hash) ?? (id === undefined ? "#/" : `#/contests/${id}`);
  let pending: string | undefined;
  let go: ((route: string) => void) | undefined;
  writeRoute(history, path + last, false, opening, true);
  let length = history.length;
  const owns = (): boolean => {
    const entry: unknown = history.state;
    return isRecord(entry) && entry["opening"] === opening;
  };
  const follow = (event: Event): void => {
    const route = publicRoute(location.hash);
    const edited = history.state === null && (event.type === "hashchange" || history.length > length);
    if (route === undefined || (!owns() && !edited) || location.pathname !== path || location.search !== "") {
      onExit();
      return;
    }
    if (edited) {
      writeRoute(history, path + route, false, opening);
      length = history.length;
    }
    if (last !== route || pending !== undefined) {
      pending = go === undefined ? route : undefined;
      last = route;
      go?.(route);
    }
  };
  for (const event of ["popstate", "hashchange", "pageshow"]) {
    globalThis.addEventListener(event, follow, {signal});
  }
  return {
    owns, restore,
    ready: (send: (route: string) => void) => {
      go = send;
      if (pending !== undefined) {
        send(pending);
        pending = undefined;
      }
    },
    write: (route: string, isNew: boolean) => {
      if (pending === undefined && owns()) {
        last = route;
        const entry: unknown = history.state;
        writeRoute(history, path + route, isNew, opening, !isNew && isRecord(entry) && entry["initial"] === true);
        length = history.length;
      }
    },
  };
};
