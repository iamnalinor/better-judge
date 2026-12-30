import type { InstanceRef, UserIdentity } from "@better-judge/contract";
import type { WebStorageAccountStore } from "@better-judge/provider-ejudge";
import type { ContestApp } from "@better-judge/ui";

import type { SiteParticipant } from "../domain/filled-login.ts";
import type { AccountRestore } from "./restore-gate.tsx";

const normalizeName = (value: string): string =>
  value.replaceAll("\u{00A0}", " ").replaceAll(/\s+/gu, " ").trim();

const isSameParticipant = (
  user: Pick<UserIdentity, "displayName" | "login">,
  siteParticipant: SiteParticipant | undefined,
): boolean => {
  if (siteParticipant === undefined) {
    return true;
  }
  if (siteParticipant.kind === "authenticated-unknown") {
    return false;
  }
  const expected = normalizeName(siteParticipant.value);
  if (expected === "") {
    return false;
  }
  if (siteParticipant.kind === "login") {
    return normalizeName(user.login) === expected;
  }
  return normalizeName(user.login) === expected || normalizeName(user.displayName) === expected;
};

const ignoreSyncRejection = async (task: Promise<unknown> | undefined): Promise<void> => {
  try {
    await task;
  } catch {
    // Cross-tab account sync is best-effort; foreground actions handle auth errors.
  }
};

export const bindAccountStorage = ({
  app,
  instance,
  saved,
  siteParticipant,
}: {
  readonly app: ContestApp;
  readonly instance: InstanceRef;
  readonly saved: WebStorageAccountStore;
  readonly siteParticipant: SiteParticipant | undefined;
}) => {
  const eligible = () => {
    const snapshot = saved.load(instance);
    return snapshot !== undefined && isSameParticipant(snapshot.user, siteParticipant)
      ? snapshot
      : undefined;
  };
  let attempted = eligible();
  let pending: AbortController | undefined;
  const restore = async (parent?: AbortSignal): Promise<void> => {
    const snapshot = eligible();
    if (snapshot === undefined) {
      return;
    }
    const controller = new AbortController();
    pending?.abort();
    pending = controller;
    const signal =
      parent === undefined ? controller.signal : AbortSignal.any([controller.signal, parent]);
    try {
      await app.account?.restore(signal);
    } catch (error) {
      if (!controller.signal.aborted) {
        throw error;
      }
    } finally {
      if (pending === controller) {
        pending = undefined;
      }
    }
  };
  const accountRestore: AccountRestore = {
    shouldRestore: app.account !== undefined && attempted !== undefined,
    restore: async (signal) => {
      attempted = eligible();
      await restore(signal);
    },
    clear: () => {
      if (attempted !== undefined) {
        saved.forget(attempted);
      }
    },
  };
  const unsubscribeSessions = app.subscribeSessions(() => {
    const user = app.account?.getUser();
    if (user !== undefined) {
      saved.accept(user);
    }
  });
  const unsubscribeExternal = saved.subscribeExternalChange(() => {
    pending?.abort();
    if (saved.load(instance) === undefined) {
      void ignoreSyncRejection(app.logoutAll());
    } else {
      void ignoreSyncRejection(restore());
    }
  });
  return {
    accountRestore,
    unbindStorage: () => {
      pending?.abort();
      unsubscribeSessions();
      unsubscribeExternal();
    },
  };
};
