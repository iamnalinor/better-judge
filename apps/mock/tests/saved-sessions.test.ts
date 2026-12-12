// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";

import { createSavedSessions } from "../src/saved-sessions.ts";

const instance = { origin: "https://judge.invalid", entryPath: "/cgi-bin/new-client" };
const first = {
  ref: { instance, contestId: "1" },
  user: { id: "2", login: "participant", displayName: "Participant" },
  pair: { SID: "aaaaaaaaaaaaaaaa", EJSID: "bbbbbbbbbbbbbbbb" },
};

describe("demo session storage", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("restores independent contests after creating a fresh store and clears them on logout", () => {
    const saved = createSavedSessions(instance);
    const second = { ...first, ref: { ...first.ref, contestId: "2" } };
    saved.remember(first);
    saved.remember(second);

    const reopened = createSavedSessions(instance);
    expect(reopened.load()).toEqual([first, second]);
    reopened.clear(first.ref);
    expect(saved.load()).toEqual([second]);
    reopened.clear();
    expect(saved.load()).toEqual([]);
  });

  it("keeps a replacement session when an older restoration reports expiry", () => {
    const saved = createSavedSessions(instance);
    const replacement = { ...first, pair: { ...first.pair, SID: "cccccccccccccccc" } };
    saved.remember(first);
    saved.remember(replacement);

    saved.forgetExpired(first);
    expect(saved.load()).toEqual([replacement]);
    saved.forgetExpired(replacement);
    expect(saved.load()).toEqual([]);
  });
});
