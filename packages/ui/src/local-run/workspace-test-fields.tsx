import type { JSX } from "react";

import type { LocalTest } from "@better-judge/contract";

export const WorkspaceTestFields = ({
  test,
  isSample,
  onEdit,
  onToggleExpected,
}: {
  readonly test: LocalTest;
  readonly isSample: boolean;
  readonly onEdit: (field: "expected" | "input", value: string) => void;
  readonly onToggleExpected: (isChecked: boolean) => void;
}): JSX.Element => (
  <div className="grid gap-2.5">
    {!isSample && (
      <label className="flex items-center gap-2 text-caption text-muted">
        <input
          checked={test.expected !== undefined}
          onChange={(event) => {
            onToggleExpected(event.target.checked);
          }}
          type="checkbox"
        />
        Проверять вывод
      </label>
    )}
    {(["input", "expected"] as const).map((field) => (
      <label className="flex flex-col gap-1.5 text-caption text-faint" key={field}>
        {field === "input" ? "Ввод" : "Ожидаемый вывод"}
        <textarea
          className={`field-sizing-content max-h-80 min-h-24 resize-none overflow-auto rounded-md border border-rule px-2.5 py-2 font-mono text-footnote/5 text-ink outline-offset-0 ${isSample ? "bg-wash2" : "bg-card"}`}
          data-test-input={field === "input" ? "" : undefined}
          disabled={field === "expected" && !isSample && test.expected === undefined}
          onChange={(event) => {
            onEdit(field, event.target.value);
          }}
          readOnly={isSample}
          rows={4}
          spellCheck={false}
          value={test[field] ?? ""}
        />
      </label>
    ))}
  </div>
);
