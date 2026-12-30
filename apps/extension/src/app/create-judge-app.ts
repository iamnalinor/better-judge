import { browser } from "@wxt-dev/browser";

import { createHseAdapter, type HseAdapter, shortNamesAdapter } from "@better-judge/adapters";
import { type InstanceRef, withAdapters } from "@better-judge/contract";
import { createEjudgeProvider, createWebStorageAccountStore } from "@better-judge/provider-ejudge";
import { createRunner } from "@better-judge/runner";
import { createExtTransport } from "@better-judge/transport-ext";
import { type ContestApp, createContestApp } from "@better-judge/ui";

import type { SiteParticipant } from "../domain/filled-login.ts";
import type { AccountRestore } from "./restore-gate.tsx";

import { accountStorageKey } from "../domain/app-keys.ts";
import { askBackground } from "../domain/ask-background.ts";
import { diagnostic } from "../domain/diagnostic.ts";
import { hostPattern } from "../domain/judge-address.ts";
import { accountMirror, refreshAccount } from "../storage/account-mirror.ts";
import { bindAccountStorage } from "./account-sync.ts";
import { reportAppFailure } from "./diagnostics.tsx";
import { extensionApi, isEmbedded } from "./embedding.ts";
import { onFirstAuthenticatedUser } from "./first-sign-in.ts";
import { passwordOffers } from "./password-offer.ts";

/** Set by `wxt.config.ts`, and only in the test build. */
declare const COURSE_TEST_ORIGIN: string | undefined;

const testOrigin = typeof COURSE_TEST_ORIGIN === "undefined" ? undefined : COURSE_TEST_ORIGIN;

/** What the app itself needs from the course pages; the rest comes through the sessions. */
export type CoursePages = Pick<HseAdapter, "refreshGroup" | "subscribe"> & {
  readonly stream: ReturnType<HseAdapter["stream"]> | undefined;
};

const checkedSnapshots = (
  saved: ReturnType<typeof createWebStorageAccountStore>,
  instance: InstanceRef,
) => ({
  ...saved,
  isCurrent: async (snapshot: ReturnType<typeof saved.load>) => {
    await refreshAccount(localStorage);
    return JSON.stringify(snapshot) === JSON.stringify(saved.load(instance));
  },
  isVersionCurrent: async (version: number) => {
    await refreshAccount(localStorage);
    return saved.captureVersion() === version;
  },
});

const recordSignInFor = (instance: InstanceRef): (() => void) => {
  const send = async (): Promise<void> => {
    try {
      await askBackground({ type: "first-sign-in", pattern: hostPattern(instance) });
      reportAppFailure("first-sign-in");
    } catch (error) {
      reportAppFailure("first-sign-in", diagnostic("first-sign-in", error));
    }
  };
  return () => {
    void send();
  };
};

/**
The background persists encrypted sessions. Only this app document holds its private mirror.
*/
export const createJudgeApp = (
  instance: InstanceRef,
  siteParticipant?: SiteParticipant,
): {
  readonly accountRestore: AccountRestore;
  readonly app: ContestApp;
  readonly course: CoursePages;
  readonly dispose: () => void;
} => {
  const transport = createExtTransport({ api: extensionApi, extensionOrigin: location.origin });
  // installStorage replaces localStorage with the synchronous storage.local mirror before mount.
  const saved = createWebStorageAccountStore({
    storageKey: accountStorageKey(instance),
    storage: accountMirror(localStorage),
  });
  const accountSnapshots = checkedSnapshots(saved, instance);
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
  const app: ContestApp = createContestApp({
    ...(isEmbedded &&
      location.protocol === "chrome-extension:" && {
        credentials: passwordOffers(() => app.account?.getUser()?.login),
      }),
    provider: withAdapters(createEjudgeProvider({ transport, accountSnapshots }), [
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
  const { accountRestore, unbindStorage } = bindAccountStorage({
    app,
    instance,
    saved,
    siteParticipant,
  });
  onFirstAuthenticatedUser(app, recordSignInFor(instance));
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
