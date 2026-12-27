import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { languageId, problemId } from "@better-judge/contract";

import { useWorkspaceTestDrafts } from "../src/local-run/workspace-test-drafts.ts";
import {
  buildCompileSettingsKey,
  loadCompileOverride,
  saveCompileOverride,
} from "../src/screens/workspace/compiler-settings.ts";
import {
  buildDraftKey,
  loadProblemDraft,
  saveProblemDraft,
} from "../src/screens/workspace/drafts.ts";
import { TEST_CONTEST_REF, TEST_USER } from "./support/mock-provider.ts";

const problem = problemId("1");
const lang = languageId("2");
const draft = { code: "print(42)", languageId: lang };
const keys = (entryPath: string) => {
  const ref = { ...TEST_CONTEST_REF, instance: { origin: globalThis.origin, entryPath } };
  return {
    code: buildDraftKey(ref, problem, TEST_USER.id),
    flags: buildCompileSettingsKey(ref, lang, TEST_USER.id),
  };
};

describe("workspace storage", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("keeps drafts and overrides independent for two entry paths on one origin", () => {
    const first = keys("/cgi-bin/new-client");
    const second = keys("/cgi-bin/team-client");
    saveProblemDraft(first.code, draft);
    saveCompileOverride(first.flags, "-O2");
    saveProblemDraft(second.code, { code: "print(1)" });
    saveCompileOverride(second.flags, "");
    expect(loadProblemDraft(first.code)).toEqual(draft);
    expect(loadCompileOverride(first.flags)).toBe("-O2");
    expect(loadProblemDraft(second.code)).toEqual({ code: "print(1)" });
    expect(loadCompileOverride(second.flags)).toBe("");
  });

  it("does not write stale tests while the adapter is still reading another tab's edit", async () => {
    const draftKey = keys("/cgi-bin/new-client").code;
    const key = `${draftKey}:tests`;
    const stale = [{ id: "custom-1", input: "old" }];
    const latest = [{ id: "custom-1", input: "new", expected: "42" }];
    const pending = Promise.withResolvers<string>();
    let cached = JSON.stringify({ tests: stale });
    localStorage.setItem(key, JSON.stringify({ tests: latest }));
    const refresh = async () => {
      cached = await pending.promise;
    };
    const refreshing = refresh();
    const read = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => cached);
    const write = vi.spyOn(Storage.prototype, "setItem");
    const hook = renderHook(() => useWorkspaceTestDrafts(draftKey), { reactStrictMode: true });
    expect(hook.result.current.customTests).toEqual(stale);
    expect(write).not.toHaveBeenCalled();
    pending.resolve(JSON.stringify({ tests: latest }));
    await refreshing;
    hook.unmount();
    const next = renderHook(() => useWorkspaceTestDrafts(draftKey));
    expect(next.result.current.customTests).toEqual(latest);
    expect(write).not.toHaveBeenCalled();
    read.mockRestore();
    expect(localStorage.getItem(key)).toBe(JSON.stringify({ tests: latest }));
    act(() => {
      next.result.current.addEmptyTest();
    });
    expect(write).toHaveBeenCalledExactlyOnceWith(
      key,
      JSON.stringify({ tests: [...latest, { id: "custom-2", input: "" }] }),
    );
    const edited = [{ id: "custom-1", input: "edited", expected: "42" }];
    act(() => {
      next.result.current.setCustomTests(edited);
    });
    expect(localStorage.getItem(key)).toBe(JSON.stringify({ tests: edited }));
    act(() => {
      next.result.current.setCustomTests([]);
    });
    expect(localStorage.getItem(key)).toBe(JSON.stringify({ tests: [] }));
  });

  it("ignores legacy unscoped custom tests and persists scoped custom tests", () => {
    const oldTests = `bj:draft:${encodeURIComponent(globalThis.origin)}:2401:1:${encodeURIComponent(TEST_USER.id)}:tests`;
    const tests = [{ id: "custom-1", input: "31 19", expected: "50" }];
    localStorage.setItem(oldTests, JSON.stringify({ tests }));
    const scopedKey = keys("/ejudge/cgi-bin/new-client").code;
    const hook = renderHook(() => useWorkspaceTestDrafts(scopedKey));
    expect(hook.result.current.customTests).toEqual([]);
    expect(localStorage.getItem(`${scopedKey}:tests`)).toBeNull();
    act(() => {
      hook.result.current.setCustomTests(tests);
    });
    const reloaded = renderHook(() => useWorkspaceTestDrafts(scopedKey));
    expect(reloaded.result.current.customTests).toEqual(tests);
  });

  it("ignores legacy unscoped keys and updates or clears scoped drafts and overrides", () => {
    const original = keys("/ejudge/cgi-bin/new-client");
    const other = keys("/other/cgi-bin/new-client");
    const scope = `${encodeURIComponent(globalThis.origin)}:2401`;
    const oldDraft = `bj:draft:${scope}:1:${encodeURIComponent(TEST_USER.id)}`;
    const oldFlags = `bj:local-compile:${scope}:2`;
    localStorage.setItem(oldDraft, JSON.stringify(draft));
    localStorage.setItem(oldFlags, "-O2");
    // Flags saved before the key had a participant ID cannot be attributed to anyone.
    localStorage.setItem(original.flags.slice(0, original.flags.lastIndexOf(":")), "-O2");
    expect(loadProblemDraft(other.code)).toBeNull();
    expect(loadCompileOverride(other.flags)).toBeNull();
    expect(loadProblemDraft(original.code)).toBeNull();
    expect(loadCompileOverride(original.flags)).toBeNull();
    saveProblemDraft(original.code, { code: "" });
    saveCompileOverride(original.flags, "");
    expect(loadProblemDraft(original.code)).toEqual({ code: "" });
    expect(loadCompileOverride(original.flags)).toBe("");
    expect(localStorage.getItem(oldDraft)).toBe(JSON.stringify(draft));
    saveCompileOverride(original.flags, null);
    expect(loadCompileOverride(original.flags)).toBeNull();
  });

  it("reports whether saving a problem draft succeeded", () => {
    const { code } = keys("/cgi-bin/new-client");
    expect(saveProblemDraft(code, draft)).toBe("saved");
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Quota exceeded", "QuotaExceededError");
    });
    expect(saveProblemDraft(code, { code: "print(1)" })).toBe("failed");
  });
});
