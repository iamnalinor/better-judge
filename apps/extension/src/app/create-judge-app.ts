import { browser } from "@wxt-dev/browser";

import { createHseAdapter, type HseAdapter, shortNamesAdapter } from "@better-judge/adapters";
import { type InstanceRef, type UserIdentity, withAdapters } from "@better-judge/contract";
import { createEjudgeProvider, createWebStorageAccountStore } from "@better-judge/provider-ejudge";
import { createRunner } from "@better-judge/runner";
import { createExtTransport } from "@better-judge/transport-ext";
import { type ContestApp, createContestApp } from "@better-judge/ui";

import type { AccountRestore } from "./restore-gate.tsx";

import { accountStorageKey } from "../domain/app-keys.ts";
import { askBackground } from "../domain/ask-background.ts";
import { diagnostic } from "../domain/diagnostic.ts";
import { hostPattern } from "../domain/judge-address.ts";
import { reportAppFailure } from "./diagnostics.tsx";
import { extensionApi } from "./embedding.ts";
import { onFirstSignIn } from "./first-sign-in.ts";

/** Set by `wxt.config.ts`, and only in the test build. */
declare const COURSE_TEST_ORIGIN: string | undefined;

const testOrigin = typeof COURSE_TEST_ORIGIN === "undefined" ? undefined : COURSE_TEST_ORIGIN;

/** What the app itself needs from the course pages; the rest comes through the sessions. */
export type CoursePages = Pick<HseAdapter, "refreshGroup" | "subscribe"> & {
  readonly stream: ReturnType<HseAdapter["stream"]> | undefined;
};

const normalizeName = (value: string): string =>
  value.replaceAll("\u{00A0}", " ").replaceAll(/\s+/gu, " ").trim();

const isSameParticipant = (
  user: Pick<UserIdentity, "displayName" | "login">,
  siteUser: string | undefined,
): boolean => {
  if (siteUser === undefined) {
    return true;
  }
  const expected = normalizeName(siteUser);
  return (
    expected === "" ||
    normalizeName(user.login) === expected ||
    normalizeName(user.displayName) === expected
  );
};

const ignoreSyncRejection = async (task: Promise<unknown> | undefined): Promise<void> => {
  try {
    await task;
  } catch {
    // Cross-tab account sync is best-effort; foreground actions handle auth errors.
  }
};

const bindAccountStorage = ({
  app,
  instance,
  saved,
  siteUser,
}: {
  readonly app: ContestApp;
  readonly instance: InstanceRef;
  readonly saved: ReturnType<typeof createWebStorageAccountStore>;
  readonly siteUser: string | undefined;
}): (() => void) => {
  const unsubscribeSessions = app.subscribeSessions(() => {
    const user = app.account?.getUser();
    if (user !== undefined) {
      saved.accept(user);
    }
  });
  const unsubscribeExternal = saved.subscribeExternalChange(() => {
    const nextSaved = saved.load(instance);
    const currentUser = app.account?.getUser();
    if (nextSaved === undefined && currentUser !== undefined) {
      void ignoreSyncRejection(app.logoutAll());
    } else if (
      nextSaved !== undefined &&
      nextSaved.user.id !== currentUser?.id &&
      isSameParticipant(nextSaved.user, siteUser)
    ) {
      void ignoreSyncRejection(app.account?.restore());
    }
  });
  return () => {
    unsubscribeSessions();
    unsubscribeExternal();
  };
};

const createAccountRestore = (
  app: ContestApp,
  saved: ReturnType<typeof createWebStorageAccountStore>,
  { instance, siteUser }: { readonly instance: InstanceRef; readonly siteUser: string | undefined },
): AccountRestore => {
  const initialSnapshot = saved.load(instance);
  return {
    shouldRestore:
      app.account !== undefined &&
      initialSnapshot !== undefined &&
      isSameParticipant(initialSnapshot.user, siteUser),
    clear: saved.clear,
    restore: async (signal) => {
      await app.account?.restore(signal);
    },
  };
};

/**
Wires the participant app to a judge. Account session snapshots (`SID`/`EJSID`) live only in
`storage.local` (through the synchronous mirror installed before mount), never in React state,
logs, or passwords.
*/
export const createJudgeApp = (
  instance: InstanceRef,
  siteUser?: string,
): {
  readonly accountRestore: AccountRestore;
  readonly app: ContestApp;
  readonly course: CoursePages;
  readonly dispose: () => void;
} => {
  const transport = createExtTransport({ api: extensionApi, extensionOrigin: location.origin });
  // installStorage replaces localStorage with the synchronous storage.local mirror before mount.
  const saved = createWebStorageAccountStore({ storageKey: accountStorageKey(instance) });
  const hse = createHseAdapter({
    ...(testOrigin !== undefined && { testOrigin }),
    deadlineStorage: {
      getItem: (key) => localStorage.getItem(key),
      setItem: (key, value) => {
        localStorage.setItem(key, value);
      },
      removeItem: (key) => {
        localStorage.removeItem(key);
      },
    },
  });
  const runner = createRunner({ assetsBaseUrl: browser.runtime.getURL("/bj/runner/") });
  const app = createContestApp({
    provider: withAdapters(createEjudgeProvider({ transport, accountSnapshots: saved }), [
      {
        ...hse,
        catalog: (context) => ({
          ...hse.catalog(context),
          // No course matches on failure. The account still has to load its own list.
          load: async (signal) => {
            const listing = await hse.stream(context).read(signal);
            return listing.error === undefined ? (listing.value ?? []) : [];
          },
        }),
      },
      shortNamesAdapter,
    ]),
    instance,
    runner,
  });
  const unbindStorage = bindAccountStorage({ app, instance, saved, siteUser });
  const recordSignIn = async (): Promise<void> => {
    try {
      await askBackground({ type: "first-sign-in", pattern: hostPattern(instance) });
      reportAppFailure("first-sign-in");
    } catch (error) {
      reportAppFailure("first-sign-in", diagnostic("first-sign-in", error));
    }
  };
  onFirstSignIn(app, () => {
    void recordSignIn();
  });
  const accountRestore = createAccountRestore(app, saved, { instance, siteUser });
  const course: CoursePages = {
    stream: hse.matches(instance) ? hse.stream({ instance, transport }) : undefined,
    subscribe: hse.subscribe,
    refreshGroup: hse.refreshGroup,
  };
  return {
    accountRestore,
    app,
    course,
    dispose: () => {
      unbindStorage();
      app.dispose();
      app.queryClient.clear();
      runner.dispose();
    },
  };
};
