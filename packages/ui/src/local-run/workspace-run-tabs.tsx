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

const TestFields = ({
  test,
  isSample,
  onEdit,
}: {
  readonly test: LocalTest;
  readonly isSample: boolean;
  readonly onEdit: (field: "expected" | "input", value: string) => void;
}): JSX.Element => (
  <div className="grid gap-2.5">
    {(["input", "expected"] as const).map((field) => (
      <label className="flex flex-col gap-1.5 text-caption text-faint" key={field}>
        {field === "input" ? "Ввод" : "Ожидаемый вывод"}
        <textarea
          className={`field-sizing-content max-h-80 min-h-24 resize-none overflow-auto rounded-md border border-rule px-2.5 py-2 font-mono text-footnote/5 text-ink outline-offset-0 ${isSample ? "bg-wash2" : "bg-card"}`}
          data-test-input={field === "input" ? "" : undefined}
          onChange={(event) => {
            onEdit(field, event.target.value);
          }}
          placeholder={field === "expected" && !isSample ? "Можно не заполнять" : undefined}
          readOnly={isSample}
          rows={4}
          spellCheck={false}
          value={test[field] ?? ""}
        />
      </label>
    ))}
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
    isSample: sampleTests.some((test) => test.id === selected?.id),
    selected,
    setSelectedId,
    tests,
  };
};

const prepareTest = ({ expected, ...test }: LocalTest): LocalTest =>
  expected === "" && test.id.startsWith("custom-")
    ? test
    : { ...test, ...(expected !== undefined && { expected }) };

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
        resultRef.current?.scrollIntoView({ block: "nearest" });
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
      showResult();
      onRun(tests.map((test) => prepareTest(test)));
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
  const [tab, setTab] = useState<RunTab>("tests");
  const { addTest, deleteTest, editTest, isSample, selected, setSelectedId, tests } =
    useWorkspaceTests(samples, draftKey);
  const handleAddTest = useWorkspaceRunControls({
    canRun,
    controls,
    onRun,
    running,
    setTab,
    tests,
    testsRef,
    resultRef,
    addTest,
  });
  return (
    <>
      <RunTabs count={tests.length} id={id} setTab={setTab} tab={tab} />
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
          onDelete={deleteTest}
          onPick={setSelectedId}
          sampleCount={samples.length}
          selectedId={selected?.id}
          tests={tests}
        />
        {selected !== undefined && (
          <TestFields isSample={isSample} onEdit={editTest} test={selected} />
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
      >
        {result}
      </div>
      <RunShortcuts canRun={canRun} />
    </>
  );
};
