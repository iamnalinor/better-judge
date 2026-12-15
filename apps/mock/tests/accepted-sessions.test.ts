// @vitest-environment jsdom
import { expect, it, vi } from "vitest";

import { providerError } from "@better-judge/contract";
import { createContestApp } from "@better-judge/ui";

import { acceptedSessions } from "../src/live/accepted-sessions.ts";
import { createSavedSessions } from "../src/saved-sessions.ts";
import { createStubProvider, createStubSession, TEST_REF } from "./support/dev-contest.ts";

it("never restores a rejected account after its logout fails during reauthentication", async () => {
  const { instance } = TEST_REF;
  const saved = createSavedSessions(instance);
  const snapshots = acceptedSessions(saved.remember);
  const logout = vi.fn().mockRejectedValue(new Error("offline"));
  const app = createContestApp({
    instance,
    provider: {
      ...createStubProvider(),
      login: (ref, { login }) => {
        const id = login === "alice" ? "2" : "3";
        const user = { id, login, displayName: login };
        snapshots.stage({ ref, user, pair: { SID: id.repeat(16), EJSID: "b".repeat(16) } });
        return Promise.resolve({ ...createStubSession(), user, logout });
      },
    },
  });
  const unsubscribe = snapshots.observe(app);
  try {
    await app.login(TEST_REF, { login: "alice", password: "example" });
    const recovery = app.runWithSession(TEST_REF, () =>
      Promise.reject(providerError({ kind: "sessionExpired", retryable: false }, null)),
    );
    await vi.waitFor(() => {
      expect(app.reauth.getPrompt()).not.toBeNull();
    });
    await app.reauth.submit({ login: "bob", password: "example" });
    expect(logout).toHaveBeenCalledOnce();
    expect(app.reauth.getPrompt()?.sessionMismatch).toBe(true);
    app.reauth.cancel();
    await expect(recovery).rejects.toMatchObject({ kind: "sessionExpired" });
    expect(
      createSavedSessions(instance)
        .load()
        .map((s) => s.user.login),
    ).toEqual(["alice"]);
  } finally {
    unsubscribe();
    app.dispose();
    saved.clear();
  }
});
