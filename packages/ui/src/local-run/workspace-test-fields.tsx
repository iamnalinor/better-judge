import { type JSX, useId } from "react";

import type { LocalTest } from "@better-judge/contract";

import { CheckboxToggle } from "../kit/primitives/checkbox-toggle.tsx";

export const WorkspaceTestFields = ({
  test,
  isSample,
  onEdit,
  onExpectCrash,
}: {
  readonly test: LocalTest;
  readonly isSample: boolean;
  readonly onEdit: (field: "expected" | "input", value: string) => void;
  readonly onExpectCrash: (isChecked: boolean) => void;
}): JSX.Element => {
  const id = useId();
  const fieldClass = `field-sizing-content max-h-80 min-h-24 resize-none overflow-auto rounded-md border border-rule px-2.5 py-2 font-mono text-footnote/5 text-ink outline-offset-0 ${isSample ? "bg-wash2" : "bg-card"}`;
  return (
    <div className="grid grid-cols-1 gap-1.5 text-caption text-faint">
      <label htmlFor={`${id}-input`}>Ввод</label>
      <textarea
        className={fieldClass}
        data-test-input=""
        id={`${id}-input`}
        onChange={(event) => {
          onEdit("input", event.target.value);
        }}
        readOnly={isSample}
        rows={4}
        spellCheck={false}
        value={test.input}
      />
      <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
        {test.expectCrash === true ? (
          <span>Ожидается ошибка выполнения (RT)</span>
        ) : (
          <label htmlFor={`${id}-expected`}>Ожидаемый вывод</label>
        )}
        {!isSample && (
          <CheckboxToggle checked={test.expectCrash === true} onToggle={onExpectCrash}>
            Должен упасть
          </CheckboxToggle>
        )}
      </div>
      {test.expectCrash !== true && (
        <textarea
          className={fieldClass}
          id={`${id}-expected`}
          onChange={(event) => {
            onEdit("expected", event.target.value);
          }}
          placeholder={isSample ? undefined : "Можно не заполнять"}
          readOnly={isSample}
          rows={4}
          spellCheck={false}
          value={test.expected ?? ""}
        />
      )}
    </div>
  );
};
