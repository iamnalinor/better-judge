import { expect, test, vi } from "vitest";

import { onFirstAuthenticatedUser } from "../src/app/first-sign-in.ts";
import { readAutoOpen, setAutoOpen, startAutoOpen } from "../src/domain/auto-open.ts";
import { createFakeBrowser } from "./support/fake-browser.ts";

const PATTERN = "https://contest.solutions/*";

test("no site opens by itself before the first sign-in", async () => {
  const { api } = createFakeBrowser();
  expect(await readAutoOpen(api)).toEqual([]);
  await startAutoOpen(api, PATTERN);
  expect(await readAutoOpen(api)).toEqual([PATTERN]);
});

test("a sign-in does not switch on what the user has switched off", async () => {
  const { api } = createFakeBrowser();
  await setAutoOpen(api, PATTERN, false);
  await startAutoOpen(api, PATTERN);
  expect(await readAutoOpen(api)).toEqual([]);
});

test("reports the first sign-in once and ignores other changes of the sessions", () => {
  const listeners = new Set<() => void>();
  const users: { id: string; login: string; displayName: string }[] = [];
  const onSignIn = vi.fn<() => void>();
  onFirstAuthenticatedUser(
    {
      getActiveUser: () => users[0],
      subscribeSessions: (listener) => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
    },
    onSignIn,
  );
  const change = (): void => {
    for (const listener of listeners) {
      listener();
    }
  };
  change();
  expect(onSignIn).not.toHaveBeenCalled();
  users.push({ id: "1", login: "student", displayName: "Student" });
  change();
  change();
  expect(onSignIn).toHaveBeenCalledOnce();
});
