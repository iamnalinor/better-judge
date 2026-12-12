import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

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
    flags: buildCompileSettingsKey(ref, lang),
  };
};

describe("workspace storage", () => {
  afterEach(() => {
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

  it("restores custom tests alongside the original draft only at the demo entry", () => {
    const oldTests = `bj:draft:${encodeURIComponent(globalThis.origin)}:2401:1:${encodeURIComponent(TEST_USER.id)}:tests`;
    const tests = [{ id: "custom-1", input: "31 19", expected: "50" }];
    localStorage.setItem(oldTests, JSON.stringify({ tests }));
    const other = renderHook(() => useWorkspaceTestDrafts(keys("/other/cgi-bin/new-client").code));
    expect(other.result.current.customTests).toEqual([]);
    const original = renderHook(() =>
      useWorkspaceTestDrafts(keys("/ejudge/cgi-bin/new-client").code),
    );
    expect(original.result.current.customTests).toEqual(tests);
  });

  it("restores old data only for the original same-origin host and prefers newer edits", () => {
    const original = keys("/ejudge/cgi-bin/new-client");
    const other = keys("/other/cgi-bin/new-client");
    const scope = `${encodeURIComponent(globalThis.origin)}:2401`;
    const oldDraft = `bj:draft:${scope}:1:${encodeURIComponent(TEST_USER.id)}`;
    const oldFlags = `bj:local-compile:${scope}:2`;
    localStorage.setItem(oldDraft, JSON.stringify(draft));
    localStorage.setItem(oldFlags, "-O2");
    expect(loadProblemDraft(other.code)).toBeNull();
    expect(loadCompileOverride(other.flags)).toBeNull();
    expect(loadProblemDraft(original.code)).toEqual(draft);
    expect(loadCompileOverride(original.flags)).toBe("-O2");
    saveProblemDraft(original.code, { code: "" });
    saveCompileOverride(original.flags, "");
    expect(loadProblemDraft(original.code)).toEqual({ code: "" });
    expect(loadCompileOverride(original.flags)).toBe("");
    expect(localStorage.getItem(oldDraft)).toBe(JSON.stringify(draft));
    saveCompileOverride(original.flags, null);
    expect(loadCompileOverride(original.flags)).toBeNull();
  });
});
