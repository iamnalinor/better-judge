import type { JSX } from "react";

import type { LocalTest } from "@better-judge/contract";

export const WorkspaceTestFields = ({
  test,
  isSample,
  onEdit,
}: {
  readonly test: LocalTest;
  readonly isSample: boolean;
  readonly onEdit: (field: "expected" | "input", value: string) => void;
}): JSX.Element => (
  <div className="grid grid-cols-1 gap-2.5">
    {(["input", "expected"] as const).map((field) => (
      <label className="flex flex-col gap-1.5 text-caption text-faint" key={field}>
        {field === "input" ? "Ввод" : "Ожидаемый вывод"}
        <textarea
          className={`field-sizing-content max-h-80 min-h-24 resize-none overflow-auto rounded-md border border-rule px-2.5 py-2 font-mono text-footnote/5 text-ink outline-offset-0 ${isSample ? "bg-wash2" : "bg-card"}`}
          data-test-input={field === "input" ? "" : undefined}
          onChange={(event) => {
            onEdit(field, event.target.value);
          }}
          placeholder={!isSample && field === "expected" ? "Можно не заполнять" : undefined}
          readOnly={isSample}
          rows={4}
          spellCheck={false}
          value={test[field] ?? ""}
        />
      </label>
    ))}
  </div>
);
