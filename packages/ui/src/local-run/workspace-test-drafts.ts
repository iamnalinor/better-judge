import { type Dispatch, type SetStateAction, useEffect, useRef, useState } from "react";

import type { LocalTest } from "@better-judge/contract";

import { readWorkspaceItem } from "../screens/workspace/workspace-storage.ts";

const hasValidExpectation = (value: object): boolean =>
  (!("expectCrash" in value) || typeof value.expectCrash === "boolean") &&
  (!("expected" in value) || typeof value.expected === "string");

const isStoredTest = (value: unknown): value is LocalTest => {
  return (
    typeof value === "object" &&
    value !== null &&
    "id" in value &&
    typeof value.id === "string" &&
    /^custom-\d+$/u.test(value.id) &&
    "input" in value &&
    typeof value.input === "string" &&
    hasValidExpectation(value)
  );
};

const readTests = (key: string | undefined): readonly LocalTest[] => {
  try {
    const raw = key === undefined ? null : readWorkspaceItem(key);
    const parsed: unknown = raw === null ? [] : JSON.parse(raw);
    // Both historical draft formats are accepted. An empty field skips comparison.
    const tests =
      typeof parsed === "object" && parsed !== null && "tests" in parsed ? parsed.tests : parsed;
    return Array.isArray(tests)
      ? tests
          .filter(isStoredTest)
          .map(({ expected, ...test }) =>
            expected === "" || expected === undefined ? test : { ...test, expected },
          )
      : [];
  } catch {
    return [];
  }
};

export const useWorkspaceTestDrafts = (
  draftKey: string | undefined,
): {
  readonly addEmptyTest: () => string;
  readonly customTests: readonly LocalTest[];
  readonly setCustomTests: Dispatch<SetStateAction<readonly LocalTest[]>>;
} => {
  const key = draftKey === undefined || draftKey === "" ? undefined : `${draftKey}:tests`;
  const [customTests, setCustomTests] = useState(() => readTests(key));
  const [hasEdits, setHasEdits] = useState(false);
  const editTests: Dispatch<SetStateAction<readonly LocalTest[]>> = (change) => {
    setHasEdits(true);
    setCustomTests(change);
  };
  const nextIdRef = useRef(0);

  useEffect(() => {
    // The panel is keyed by draft. Its first read can lag behind another tab's changes.
    if (!hasEdits || key === undefined) {
      return;
    }
    try {
      localStorage.setItem(key, JSON.stringify({ tests: customTests }));
    } catch {
      // Keep tests editable when storage is disabled.
    }
  }, [customTests, hasEdits, key]);

  return {
    addEmptyTest: (): string => {
      const highest = Math.max(
        nextIdRef.current,
        ...customTests.map((test) => Number(test.id.slice(7))),
      );
      nextIdRef.current = highest + 1;
      const id = `custom-${nextIdRef.current}`;
      editTests((previous) => [...previous, { id, input: "" }]);
      return id;
    },
    customTests,
    setCustomTests: editTests,
  };
};
