import { browser } from "@wxt-dev/browser";

import { createHseAdapter, type HseAdapter, shortNamesAdapter } from "@better-judge/adapters";
import { type InstanceRef, withAdapters } from "@better-judge/contract";
import { createEjudgeProvider } from "@better-judge/provider-ejudge";
import { createRunner } from "@better-judge/runner";
import { createExtTransport } from "@better-judge/transport-ext";
import { type ContestApp, createContestApp } from "@better-judge/ui";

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

/**
Wires the participant app to a judge. It gets no credential store and no session snapshots, so the
password, SID and EJSID stay in the memory of this page and disappear with it.
*/
export const createJudgeApp = (
  instance: InstanceRef,
): { readonly app: ContestApp; readonly course: CoursePages; readonly dispose: () => void } => {
  const transport = createExtTransport({ api: extensionApi, extensionOrigin: location.origin });
  const hse = createHseAdapter({
    ...(testOrigin !== undefined && { testOrigin }),
    // installStorage replaces localStorage with the synchronous storage.local mirror before mount.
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
    provider: withAdapters(createEjudgeProvider({ transport }), [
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
  const course: CoursePages = {
    stream: hse.matches(instance) ? hse.stream({ instance, transport }) : undefined,
    subscribe: hse.subscribe,
    refreshGroup: hse.refreshGroup,
  };
  return {
    app,
    course,
    dispose: () => {
      app.dispose();
      app.queryClient.clear();
      runner.dispose();
    },
  };
};
