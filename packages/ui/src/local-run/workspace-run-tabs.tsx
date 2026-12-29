import {
  type JSX,
  type ReactNode,
  type Ref,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import type { LocalTest, SampleTest } from "@better-judge/contract";

import type { TestTone } from "./local-run-tones.ts";

import { useMessages } from "../i18n/messages.ts";
import { Plus, X } from "../kit/primitives/icons.tsx";
import { keysText, SHORTCUTS } from "../kit/primitives/kbd.tsx";
import { Tabs } from "../kit/primitives/tabs.tsx";
import { formatTestLabel } from "./local-run-model.ts";
import { WorkspaceSelectionContext } from "./local-run-result.tsx";
import { RunShortcuts } from "./run-shortcuts.tsx";
import { WorkspaceTestFields } from "./workspace-test-fields.tsx";
import { useWorkspaceTests } from "./workspace-tests.ts";

export type WorkspaceRunControls = {
  readonly run: () => void;
  /** True only when this call cancelled the active job. */
  readonly stop: () => boolean;
  readonly showResult: () => void;
  readonly addTest: () => void;
};

const TONE_CLASS: Readonly<Record<TestTone, string>> = {
  ok: "bj-tone-ok",
  bad: "bj-tone-bad",
  none: "bg-wash text-ink",
};

const TestPicker = ({
  tests,
  sampleCount,
  selectedId,
  onPick,
  onAdd,
  onDelete,
  tones,
}: {
  readonly tones: ReadonlyMap<string, TestTone>;
  readonly tests: readonly LocalTest[];
  readonly sampleCount: number;
  readonly selectedId: string | undefined;
  readonly onPick: (id: string) => void;
  readonly onAdd: () => void;
  readonly onDelete: (id: string) => void;
}): JSX.Element => {
  const m = useMessages();
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {tests.map((test, index) => {
        const isSample = index < sampleCount;
        const label = formatTestLabel(index, m);
        const isSelected = selectedId === test.id;
        return (
          <div
            className={[
              "bj-press flex h-8 items-center rounded-md border px-2 text-footnote",
              TONE_CLASS[tones.get(test.id) ?? "none"],
              isSelected ? "border-current" : "border-transparent",
            ].join(" ")}
            key={test.id}
          >
            <button
              aria-pressed={isSelected}
              className="h-8 border-0 bg-transparent px-0.5 text-inherit"
              onClick={() => {
                onPick(test.id);
              }}
              type="button"
            >
              {label}
            </button>
            {!isSample && (
              <button
                aria-label={m.deleteTest(label)}
                className="flex h-8 items-center border-0 bg-transparent pr-0.5 pl-1 text-inherit opacity-70"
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
        aria-label={m.addTest}
        className="bj-press flex size-8 items-center justify-center rounded-md text-muted hover:bg-wash"
        onClick={onAdd}
        title={m.newTestShortcut(keysText(SHORTCUTS.addTest))}
        type="button"
      >
        <Plus size={15} />
      </button>
    </div>
  );
};

type WorkspaceRunTabsProps = {
  readonly canRun: boolean;
  readonly controls: Ref<WorkspaceRunControls>;
  readonly draftKey: string | undefined;
  readonly onRun: (tests: readonly LocalTest[]) => void;
  readonly onStop: () => boolean;
  readonly result: ReactNode;
  readonly running: boolean;
  readonly samples: readonly SampleTest[];
  readonly tones: ReadonlyMap<string, TestTone>;
};

const useWorkspaceRunControls = ({
  canRun,
  controls,
  onRun,
  onStop,
  running,
  setTab,
  tests,
  testsRef,
  resultRef,
  addTest,
}: Pick<WorkspaceRunTabsProps, "canRun" | "controls" | "onRun" | "onStop" | "running"> & {
  readonly setTab: (tab: RunTab) => void;
  readonly tests: readonly LocalTest[];
  readonly testsRef: React.RefObject<HTMLDivElement | null>;
  readonly resultRef: React.RefObject<HTMLDivElement | null>;
  readonly addTest: () => void;
}) => {
  const focusNewTestRef = useRef(false);
  useLayoutEffect(() => {
    if (!focusNewTestRef.current) {
      return;
    }

    focusNewTestRef.current = false;
    testsRef.current?.querySelector<HTMLElement>("[data-test-input]")?.focus();
  }, [tests.length, testsRef]);
  const handleAddTest = (): void => {
    focusNewTestRef.current = true;
    addTest();
    setTab("tests");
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
    stop: onStop,
    run: () => {
      if (!canRun || running) {
        return;
      }
      if (tests.length === 0) {
        handleAddTest();
        return;
      }
      showResult();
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
}): JSX.Element => {
  const m = useMessages();
  return (
    <Tabs
      idPrefix={id}
      onChange={setTab}
      tabs={[
        {
          id: "tests",
          label: (
            <>
              {m.tests} <span className="ml-1 font-normal text-faint">{count}</span>
            </>
          ),
        },
        { id: "result", label: m.runOutput },
      ]}
      value={tab}
    />
  );
};

const useRunSelection = (
  tests: ReturnType<typeof useWorkspaceTests>,
  onRun: WorkspaceRunTabsProps["onRun"],
) => {
  const [id, setId] = useState<string>();
  const select = tests.setSelectedId;
  const selection = useMemo(() => ({ id, select }), [id, select]);
  const run = (submitted: readonly LocalTest[]): void => {
    setId(tests.selected?.id);
    onRun(submitted);
  };
  return { selection, run };
};

export const WorkspaceRunTabs = (props: WorkspaceRunTabsProps): JSX.Element => {
  const { canRun, controls, draftKey, onRun, onStop, result, running, samples, tones } = props;
  const id = useId();
  const testsRef = useRef<HTMLDivElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState<RunTab>("tests");
  const testState = useWorkspaceTests(samples, draftKey, () => {
    setTab("tests");
  });
  const { selection, run } = useRunSelection(testState, onRun);
  const handleAddTest = useWorkspaceRunControls({
    canRun,
    controls,
    onRun: run,
    onStop,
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
          tones={tones}
        />
        {testState.selected !== undefined && (
          <WorkspaceTestFields
            isSample={testState.isSample}
            onEdit={testState.editTest}
            onExpectCrash={testState.setExpectCrash}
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
        <WorkspaceSelectionContext value={selection}>{result}</WorkspaceSelectionContext>
      </div>
      <RunShortcuts canRun={canRun} />
    </>
  );
};
