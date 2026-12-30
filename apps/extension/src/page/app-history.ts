import type { PageCover } from "./page-cover.ts";

import { publicRoute, routeContestId } from "../domain/app-route.ts";
import { parseContestId } from "../domain/judge-address.ts";
import { isRecord } from "../domain/messages.ts";
import { isAppEntry, writeRoute } from "./view.ts";

const cleanup: { afterReturn?: AbortController } = {};

const publicSite = (path: string, id: string | undefined, anchor = ""): string =>
  path + (id === undefined ? "" : `?contest_id=${id}`) + anchor;

const isForeignContest = (
  event: Event | undefined,
  id: string | undefined,
  targetId: string | undefined,
): targetId is string =>
  event !== undefined && id !== undefined && targetId !== undefined && targetId !== id;

/** A frame that has died cannot answer. */
const ANSWER_MS = 1000;

/** The original state belongs only to the initial entry. Never retain the site's private URL. */
const rememberSite = (opening: string, clientPath: string, lifetime?: AbortSignal) => {
  cleanup.afterReturn?.abort();
  const { pathname, hash, search } = location;
  const anchor = /^#[\w-]+$/u.test(hash) ? hash : "";
  const state: unknown = isAppEntry(history.state) ? null : history.state;
  const id = parseContestId(new URLSearchParams(search).get("contest_id") ?? "");
  const restore = (event?: Event): void => {
    const entry: unknown = history.state;
    if (!isRecord(entry) || entry["opening"] !== opening) {
      return;
    }
    const isInitial = entry["initial"] === true;
    const targetId = isInitial
      ? (id ?? routeContestId(location.hash))
      : (routeContestId(location.hash) ?? id);
    if (isForeignContest(event, id, targetId)) {
      location.replace(publicSite(clientPath, targetId));
      return;
    }
    history.replaceState(
      isInitial ? state : null,
      "",
      publicSite(isInitial ? pathname : location.pathname, targetId, isInitial ? anchor : ""),
    );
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

type AppFrame = {
  readonly go: (route: string) => void;
  readonly askToLeave: () => void;
};

/** Text that is not saved keeps the app open, as the browser's own question would. */
const createExit = (onExit: () => void, signal: AbortSignal, isFrameAlive: () => boolean) => {
  let deadline: ReturnType<typeof setTimeout> | undefined;
  const stay = (): void => {
    clearTimeout(deadline);
    deadline = undefined;
  };
  signal.addEventListener("abort", stay, { once: true });
  return {
    stay,
    ask: (app: AppFrame | undefined): void => {
      if (app === undefined) {
        onExit();
        return;
      }
      deadline ??= setTimeout(() => {
        deadline = undefined;
        // Keep the editor open while its frame is still alive; only exit if the frame is gone.
        if (isFrameAlive()) {
          history.forward();
        } else {
          onExit();
        }
      }, ANSWER_MS);
      app.askToLeave();
    },
    answer: (isSaved: boolean): void => {
      if (deadline === undefined) {
        return;
      }
      stay();
      if (isSaved) {
        onExit();
      } else {
        history.forward();
      }
    },
  };
};

export const startHistory = (
  src: string,
  { signal, restore: onExit }: PageCover,
  {
    isFrameAlive,
    lifetime,
  }: { readonly isFrameAlive: () => boolean; readonly lifetime?: AbortSignal },
) => {
  const opening = crypto.randomUUID();
  const path = location.pathname.replace(/\/new-register(\.cgi)?$/u, "/new-client$1");
  const restore = rememberSite(opening, path, lifetime);
  let last = initialRoute(new URL(src));
  let pending: string | undefined;
  let app: AppFrame | undefined;
  const exit = createExit(onExit, signal, isFrameAlive);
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
    const route = publicRoute(location.hash) ?? last;
    if ((!isEdited && !isOwned()) || location.pathname + location.search !== path) {
      exit.ask(app);
      return;
    }
    exit.stay();
    if (isEdited) {
      writeRoute(history, path + route, { opening });
      length = history.length;
    }
    if (last === route) {
      return;
    }

    pending = app === undefined ? route : undefined;
    last = route;
    app?.go(route);
  };
  for (const event of ["popstate", "hashchange", "pageshow"]) {
    globalThis.addEventListener(event, follow, { signal });
  }
  return {
    isOwned,
    restore,
    ready: (frame: AppFrame) => {
      app = frame;
      if (pending === undefined) {
        return;
      }

      frame.go(pending);
      pending = undefined;
    },
    answerLeaving: exit.answer,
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
