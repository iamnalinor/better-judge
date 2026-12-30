import { useLayoutEffect } from "react";

import type { ContestRef } from "@better-judge/contract";

import type { ContestApp } from "../../app/create-contest-app.ts";

import { contestQueryKeys } from "../../app/query-keys.ts";

/** What one participant has been told about one contest. */
export type NoticeScope = {
  readonly key: string;
  readonly ref: ContestRef;
  readonly epoch: number;
  /** Ids that need no notice. Missing until the first list has loaded. */
  noticed: ReadonlySet<string> | undefined;
  /** The participant knows that the first list has not loaded. */
  hasFailed: boolean;
  /** Notices about messages, which opening the section makes needless. */
  readonly toasts: Set<string>;
  /** Results of own actions, which stay on every screen of the contest. */
  readonly results: Set<string>;
};

type Scopes = {
  active: NoticeScope | undefined;
  watcher: symbol | undefined;
  readonly byKey: Map<string, NoticeScope>;
};

/** Screens remount the watcher, so what it has already shown lives with the app. */
const scopesByApp = new WeakMap<ContestApp, Scopes>();

const pruneStaleEpochs = (app: ContestApp, byKey: Map<string, NoticeScope>): void => {
  for (const [key, scope] of byKey) {
    if (app.getLogoutEpoch(scope.ref) !== scope.epoch) {
      byKey.delete(key);
    }
  }
};

const scopesOf = (app: ContestApp): Scopes => {
  const existing = scopesByApp.get(app);
  if (existing !== undefined) {
    return existing;
  }
  const scopes: Scopes = {
    active: undefined,
    watcher: undefined,
    byKey: new Map(),
  };
  scopesByApp.set(app, scopes);
  app.subscribeSessions(() => {
    pruneStaleEpochs(app, scopes.byKey);
  });
  return scopes;
};

/** The contest and the participant on the screen, or nothing where no contest is open. */
export const activeNoticeScope = (app: ContestApp): NoticeScope | undefined =>
  scopesByApp.get(app)?.active;

export const noticeKey = (app: ContestApp, ref: ContestRef, userId: string): string =>
  JSON.stringify([...contestQueryKeys.clars(ref, userId), app.getLogoutEpoch(ref)]);

const dismissAll = (app: ContestApp, toasts: Set<string>): void => {
  for (const id of toasts) {
    app.toasts.dismiss(id);
  }
  toasts.clear();
};

export const dismissNotices = (app: ContestApp, { toasts }: NoticeScope): void => {
  dismissAll(app, toasts);
};

export const useNoticeScope = (
  app: ContestApp,
  target: { readonly key: string; readonly ref: ContestRef; readonly epoch: number },
): void => {
  const { epoch, key, ref } = target;
  useLayoutEffect(() => {
    const scopes = scopesOf(app);
    pruneStaleEpochs(app, scopes.byKey);
    const scope = scopes.byKey.get(key) ?? {
      key,
      ref,
      epoch,
      noticed: undefined,
      hasFailed: false,
      toasts: new Set<string>(),
      results: new Set<string>(),
    };
    scopes.byKey.set(key, scope);
    const leave = (left: NoticeScope): void => {
      dismissAll(app, left.toasts);
      dismissAll(app, left.results);
    };
    if (scopes.active !== undefined && scopes.active !== scope) {
      leave(scopes.active);
    }
    const watcher = Symbol();
    scopes.active = scope;
    scopes.watcher = watcher;
    return () => {
      // Another screen of this contest can take over in the same commit.
      queueMicrotask(() => {
        if (scopes.watcher !== watcher) {
          return;
        }
        leave(scope);
        scopes.active = undefined;
      });
    };
  }, [app, epoch, key, ref]);
};
