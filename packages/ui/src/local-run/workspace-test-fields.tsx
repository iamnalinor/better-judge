import { type JSX, useId } from "react";

import type { LocalTest } from "@better-judge/contract";

import { useMessages } from "../i18n/messages.ts";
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
  const m = useMessages();
  const id = useId();
  const fieldClass = `field-sizing-content max-h-80 min-h-24 resize-none overflow-auto rounded-md border border-rule px-2.5 py-2 font-mono text-footnote/5 text-ink outline-offset-0 ${isSample ? "bg-wash2" : "bg-card"}`;
  return (
    <div className="grid grid-cols-1 gap-1.5 text-caption text-faint">
      <label htmlFor={`${id}-input`}>{m.input}</label>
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
      <label className="mt-1" htmlFor={`${id}-expected`}>
        {m.expectedOutput}
      </label>
      <textarea
        className={fieldClass}
        id={`${id}-expected`}
        onChange={(event) => {
          onEdit("expected", event.target.value);
        }}
        placeholder={isSample ? undefined : m.optional}
        readOnly={isSample}
        rows={4}
        spellCheck={false}
        value={test.expected ?? ""}
      />
      {!isSample && (
        <CheckboxToggle
          checked={test.expectCrash === true}
          className="mt-1 justify-self-start"
          onToggle={onExpectCrash}
        >
          {m.expectCrash}
        </CheckboxToggle>
      )}
    </div>
  );
};
