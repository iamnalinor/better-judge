import { useEffect, useEffectEvent, useRef, useState } from "react";

import type { LocalTest, SampleTest } from "@better-judge/contract";

import { buildSampleTests } from "./local-run-model.ts";
import { useWorkspaceTestDrafts } from "./workspace-test-drafts.ts";

type WorkspaceTests = {
  readonly addTest: () => void;
  readonly deleteTest: (id: string) => void;
  readonly setExpectCrash: (isChecked: boolean) => void;
  readonly editTest: (field: "expected" | "input", value: string) => void;
  readonly isSample: boolean;
  readonly selected: LocalTest | undefined;
  readonly setSelectedId: (id: string) => void;
  readonly tests: readonly LocalTest[];
};

const isTestUndo = (event: KeyboardEvent): boolean => {
  const { target } = event;
  const isEditing =
    target instanceof Element &&
    target.closest(
      'input, textarea, select, [contenteditable]:not([contenteditable="false"]), .monaco-editor, dialog',
    ) !== null;
  return (
    !event.defaultPrevented &&
    event.code === "KeyZ" &&
    (event.ctrlKey || event.metaKey) &&
    !event.shiftKey &&
    !event.altKey &&
    !isEditing
  );
};

export const useWorkspaceTests = (
  samples: readonly SampleTest[],
  draftKey: string | undefined,
  onRestore: () => void,
): WorkspaceTests => {
  const [selectedId, setSelectedId] = useState<string>();
  const { addEmptyTest, customTests, setCustomTests } = useWorkspaceTestDrafts(draftKey);
  const sampleTests = buildSampleTests(samples);
  const tests = [...sampleTests, ...customTests];
  const selected = tests.find((test) => test.id === selectedId) ?? tests[0];
  const deletedTestsRef = useRef<{ readonly test: LocalTest; readonly index: number }[]>([]);
  const undoDelete = useEffectEvent((event: KeyboardEvent): void => {
    if (!isTestUndo(event)) {
      return;
    }
    const last = deletedTestsRef.current.pop();
    if (last === undefined) {
      return;
    }
    event.preventDefault();
    setCustomTests((previous) => previous.toSpliced(last.index, 0, last.test));
    setSelectedId(last.test.id);
    onRestore();
  });
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      undoDelete(event);
    };
    globalThis.addEventListener("keydown", handleKeyDown);
    return () => {
      globalThis.removeEventListener("keydown", handleKeyDown);
    };
  }, []);
  return {
    addTest: () => {
      setSelectedId(addEmptyTest());
    },
    deleteTest: (id: string) => {
      const index = customTests.findIndex((test) => test.id === id);
      const test = customTests[index];
      if (test === undefined) {
        return;
      }
      deletedTestsRef.current.push({ test, index });
      setCustomTests((previous) => previous.filter((item) => item.id !== id));
      if (selected?.id === id) {
        setSelectedId(tests[tests.findIndex((test) => test.id === id) - 1]?.id);
      }
    },
    setExpectCrash: (checked) => {
      setCustomTests((previous) =>
        previous.map((test) =>
          test.id === selected?.id ? { ...test, expectCrash: checked } : test,
        ),
      );
    },
    editTest: (field: "expected" | "input", value: string) => {
      setCustomTests((previous) =>
        previous.map((test) => {
          if (test.id !== selected?.id) {
            return test;
          }
          if (field === "input") {
            return { ...test, input: value };
          }
          if (value === "") {
            const { expected: _, ...rest } = test;
            return rest;
          }
          return { ...test, expected: value };
        }),
      );
    },
    isSample: sampleTests.some((test) => test.id === selected?.id),
    selected,
    setSelectedId,
    tests,
  };
};
