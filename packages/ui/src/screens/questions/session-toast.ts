import type { ContestRef } from "@better-judge/contract";

import type { ContestApp } from "../../app/create-contest-app.ts";
import type { ToastInput } from "../../app/toast-store.ts";

import { activeNoticeScope, noticeKey } from "./notice-scope.ts";

/** The participant that a result belongs to, as it was when the work started. */
export type ToastOwner = {
  readonly ref: ContestRef;
  readonly userId: string;
  readonly epoch: number;
};

export const isActiveOwner = (app: ContestApp, { epoch, ref, userId }: ToastOwner): boolean =>
  app.getLogoutEpoch(ref) === epoch && app.getSessionUser(ref)?.id === userId;

/**
A notice about a question may quote the server, so it must not outlive the participant's session. It
also belongs to one contest, and another one on the screen has nothing to do with it.
*/
export const pushSessionToast = (app: ContestApp, owner: ToastOwner, toast: ToastInput): void => {
  const scope = activeNoticeScope(app);
  if (scope?.key !== noticeKey(app, owner.ref, owner.userId) || !isActiveOwner(app, owner)) {
    return;
  }
  const id = app.toasts.push(toast);
  scope.results.add(id);
  const offSessions = app.subscribeSessions(() => {
    if (!isActiveOwner(app, owner)) {
      app.toasts.dismiss(id);
    }
  });
  const offToasts = app.toasts.subscribe(() => {
    if (app.toasts.getSnapshot().some((item) => item.id === id)) {
      return;
    }
    scope.results.delete(id);
    offSessions();
    offToasts();
  });
};
