import type { PageCover } from "./page-cover.ts";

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
    if (!isRecord(entry) || entry["opening"] !== opening) {
      return;
    }
    const current = id ?? routeContestId(location.hash);
    if (entry["initial"] === true) {
      history.replaceState(state, "", publicSite(pathname, current, anchor));
    } else {
      history.replaceState(
        null,
        "",
        publicSite(location.pathname, routeContestId(location.hash) ?? id),
      );
    }
  };
  return (shouldRestore: boolean): void => {
    if (shouldRestore) {
      restore();
    }
    const afterReturn = new AbortController();
    cleanup.afterReturn = afterReturn;
    const signal =
      lifetime === undefined ? afterReturn.signal : AbortSignal.any([lifetime, afterReturn.signal]);
    globalThis.addEventListener("popstate", restore, { signal });
  };
};

const initialRoute = (target: URL): string => {
  const id = parseContestId(target.searchParams.get("contest") ?? "");
  return publicRoute(target.hash) ?? (id === undefined ? "#/" : `#/contests/${id}`);
};

export const startHistory = (
  src: string,
  { signal, restore: onExit }: PageCover,
  lifetime?: AbortSignal,
) => {
  const opening = crypto.randomUUID();
  const restore = rememberSite(opening, lifetime);
  const path = location.pathname.replace(/\/new-register(\.cgi)?$/u, "/new-client$1");
  let last = initialRoute(new URL(src));
  let pending: string | undefined;
  let go: ((route: string) => void) | undefined;
  writeRoute(history, path + last, { opening, isInitial: true });
  let length = history.length;
  const isOwned = (): boolean => {
    const entry: unknown = history.state;
    return isRecord(entry) && entry["opening"] === opening;
  };
  const isEdit = (event: Event) =>
    history.state === null && (event.type === "hashchange" || history.length > length);
  const follow = (event: Event): void => {
    const isEdited = isEdit(event);
    const route = publicRoute(location.hash) ?? (isEdited ? last : undefined);
    if (
      route === undefined ||
      (!isEdited && !isOwned()) ||
      location.pathname + location.search !== path
    ) {
      onExit();
      return;
    }
    if (isEdited) {
      writeRoute(history, path + route, { opening });
      length = history.length;
    }
    if (last === route) {
      return;
    }

    pending = go === undefined ? route : undefined;
    last = route;
    go?.(route);
  };
  for (const event of ["popstate", "hashchange", "pageshow"]) {
    globalThis.addEventListener(event, follow, { signal });
  }
  return {
    isOwned,
    restore,
    ready: (send: (route: string) => void) => {
      go = send;
      if (pending === undefined) {
        return;
      }

      send(pending);
      pending = undefined;
    },
    write: (route: string, isNew: boolean) => {
      if (pending !== undefined || !isOwned()) {
        return;
      }

      last = route;
      const entry: unknown = history.state;
      writeRoute(history, path + route, {
        isNew,
        opening,
        isInitial: !isNew && isRecord(entry) && entry["initial"] === true,
      });
      length = history.length;
    },
  };
};
