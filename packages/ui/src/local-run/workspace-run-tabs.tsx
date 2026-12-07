import {
  type JSX,
  type ReactNode,
  type Ref,
  useId,
  useImperativeHandle,
  useRef,
  useState,
} from "react";

import type { LocalTest, SampleTest } from "@better-judge/contract";

import { Plus, X } from "../kit/primitives/icons.tsx";
import { keysText, SHORTCUTS } from "../kit/primitives/kbd.tsx";
import { Tabs } from "../kit/primitives/tabs.tsx";
import { buildSampleTests } from "./local-run-model.ts";
import { RunShortcuts } from "./run-shortcuts.tsx";
import { useWorkspaceTestDrafts } from "./workspace-test-drafts.ts";
import { WorkspaceTestFields } from "./workspace-test-fields.tsx";

export type WorkspaceRunControls = {
  readonly run: () => void;
  readonly showResult: () => void;
  readonly addTest: () => void;
};

const TestPicker = ({
  tests,
  sampleCount,
  selectedId,
  onPick,
  onAdd,
  onDelete,
}: {
  readonly tests: readonly LocalTest[];
  readonly sampleCount: number;
  readonly selectedId: string | undefined;
  readonly onPick: (id: string) => void;
  readonly onAdd: () => void;
  readonly onDelete: (id: string) => void;
}): JSX.Element => (
  <div className="flex flex-wrap items-center gap-1.5">
    {tests.map((test, index) => {
      const isSample = index < sampleCount;
      const label = isSample ? `Пример ${index + 1}` : `Тест ${index - sampleCount + 1}`;
      const isSelected = selectedId === test.id;
      return (
        <div
          className={`bj-press flex h-8 items-center rounded-md border bg-wash px-2 text-footnote text-ink ${isSelected ? "border-current" : "border-transparent"}`}
          key={test.id}
        >
          <button
            aria-pressed={isSelected}
            className="h-8 px-0.5"
            onClick={() => {
              onPick(test.id);
            }}
            type="button"
          >
            {label}
          </button>
          {!isSample && (
            <button
              aria-label={`Удалить ${label}`}
              className="flex h-8 items-center pl-1 opacity-70"
              onClick={() => {
                onDelete(test.id);
              }}
              type="button"
            >
              <X size={12} />
            </button>
          )}
        </div>
      );
    })}
    <button
      aria-label="Добавить тест"
      className="bj-press flex size-8 items-center justify-center rounded-md text-muted hover:bg-wash"
      onClick={onAdd}
      title={`Новый тест · ${keysText(SHORTCUTS.addTest)}`}
      type="button"
    >
      <Plus size={15} />
    </button>
  </div>
);

const useWorkspaceTests = (samples: readonly SampleTest[], draftKey: string | undefined) => {
  const [selectedId, setSelectedId] = useState<string>();
  const { addEmptyTest, customTests, setCustomTests } = useWorkspaceTestDrafts(draftKey);
  const sampleTests = buildSampleTests(samples);
  const tests = [...sampleTests, ...customTests];
  const selected = tests.find((test) => test.id === selectedId) ?? tests[0];
  return {
    addTest: () => {
      setSelectedId(addEmptyTest());
    },
    deleteTest: (id: string) => {
      setCustomTests((previous) => previous.filter((item) => item.id !== id));
      if (selected?.id === id) {
        setSelectedId(tests[tests.findIndex((test) => test.id === id) - 1]?.id);
      }
    },
    editTest: (field: "expected" | "input", value: string) => {
      setCustomTests((previous) =>
        previous.map((test) => (test.id === selected?.id ? { ...test, [field]: value } : test)),
      );
    },
    toggleExpected: (isChecked: boolean) => {
      setCustomTests((previous) =>
        previous.map(({ expected, ...test }) => {
          if (test.id === selected?.id) {
            return isChecked ? { ...test, expected: expected ?? "" } : test;
          }
          return expected === undefined ? test : { ...test, expected };
        }),
      );
    },
    isSample: sampleTests.some((test) => test.id === selected?.id),
    selected,
    setSelectedId,
    tests,
  };
};

type WorkspaceRunTabsProps = {
  readonly canRun: boolean;
  readonly controls: Ref<WorkspaceRunControls>;
  readonly draftKey: string | undefined;
  readonly onRun: (tests: readonly LocalTest[]) => void;
  readonly result: ReactNode;
  readonly running: boolean;
  readonly samples: readonly SampleTest[];
};

const useWorkspaceRunControls = ({
  canRun,
  controls,
  onRun,
  running,
  setTab,
  tests,
  testsRef,
  resultRef,
  addTest,
}: Pick<WorkspaceRunTabsProps, "canRun" | "controls" | "onRun" | "running"> & {
  readonly setTab: (tab: RunTab) => void;
  readonly tests: readonly LocalTest[];
  readonly testsRef: React.RefObject<HTMLDivElement | null>;
  readonly resultRef: React.RefObject<HTMLDivElement | null>;
  readonly addTest: () => void;
}) => {
  const handleAddTest = (): void => {
    addTest();
    setTab("tests");
    requestAnimationFrame(() => {
      testsRef.current?.querySelector<HTMLElement>("[data-test-input]")?.focus();
    });
  };
  const showResult = (): void => {
    setTab("result");
    if (
      !matchMedia("(min-width: 1024px)").matches &&
      resultRef.current?.scrollIntoView !== undefined
    ) {
      requestAnimationFrame(() => {
        resultRef.current?.scrollIntoView({
          behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
          block: "start",
        });
      });
    }
  };
  useImperativeHandle(controls, () => ({
    addTest: handleAddTest,
    showResult,
    run: () => {
      if (!canRun || running) {
        return;
      }
      if (tests.length === 0) {
        handleAddTest();
        return;
      }
      setTab("result");
      onRun(tests);
    },
  }));
  return handleAddTest;
};

type RunTab = "result" | "tests";

const RunTabs = ({
  count,
  id,
  setTab,
  tab,
}: {
  readonly count: number;
  readonly id: string;
  readonly setTab: (tab: RunTab) => void;
  readonly tab: RunTab;
}): JSX.Element => (
  <Tabs
    idPrefix={id}
    onChange={setTab}
    tabs={[
      {
        id: "tests",
        label: (
          <>
            Тесты <span className="ml-1 font-normal text-faint">{count}</span>
          </>
        ),
      },
      { id: "result", label: "Вывод запуска" },
    ]}
    value={tab}
  />
);

export const WorkspaceRunTabs = ({
  canRun,
  controls,
  draftKey,
  onRun,
  result,
  running,
  samples,
}: WorkspaceRunTabsProps): JSX.Element => {
  const id = useId();
  const testsRef = useRef<HTMLDivElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState<RunTab>("result");
  const testState = useWorkspaceTests(samples, draftKey);
  const handleAddTest = useWorkspaceRunControls({
    canRun,
    controls,
    onRun,
    running,
    setTab,
    tests: testState.tests,
    testsRef,
    resultRef,
    addTest: testState.addTest,
  });
  return (
    <>
      <RunTabs count={testState.tests.length} id={id} setTab={setTab} tab={tab} />
      <div
        aria-labelledby={`${id}-tab-tests`}
        className={
          tab === "tests" ? "flex min-h-0 flex-1 flex-col gap-3 overflow-auto px-5 py-4" : "hidden"
        }
        hidden={tab !== "tests"}
        id={`${id}-panel-tests`}
        ref={testsRef}
        role="tabpanel"
      >
        <TestPicker
          onAdd={handleAddTest}
          onDelete={testState.deleteTest}
          onPick={testState.setSelectedId}
          sampleCount={samples.length}
          selectedId={testState.selected?.id}
          tests={testState.tests}
        />
        {testState.selected !== undefined && (
          <WorkspaceTestFields
            isSample={testState.isSample}
            onEdit={testState.editTest}
            onToggleExpected={testState.toggleExpected}
            test={testState.selected}
          />
        )}
      </div>
      <div
        aria-labelledby={`${id}-tab-result`}
        aria-live="polite"
        className={
          tab === "result"
            ? "flex min-h-0 flex-1 scroll-mb-24 flex-col gap-3 overflow-auto px-5 py-4"
            : "hidden"
        }
        hidden={tab !== "result"}
        id={`${id}-panel-result`}
        ref={resultRef}
        role="tabpanel"
        style={{ contain: "paint" }}
      >
        {result}
      </div>
      <RunShortcuts canRun={canRun} />
    </>
  );
};
