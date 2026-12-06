import {
  type ChangeEvent,
  type JSX,
  type ReactNode,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import type {
  ContestRef,
  Language,
  LanguageId,
  ProblemId,
  ResourceLimits,
  SampleTest,
} from "@better-judge/contract";

import { Clip } from "../../kit/primitives/icons.tsx";
import { Kbd, SHORTCUTS } from "../../kit/primitives/kbd.tsx";
import { LangPicker } from "./lang-picker.tsx";
import { SubmitButtonGroup, SubmitErrorBanner } from "./submit-section.tsx";

export type WorkspaceEditorSlotProps = {
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly language?: Language | undefined;
  readonly draftKey: string;
  readonly readOnly?: boolean;
  readonly embedded?: boolean;
  readonly onSubmit?: () => void;
};

export type WorkspaceLocalRunSlotProps = {
  readonly code: string;
  readonly contestRef?: ContestRef;
  readonly loadPublishedCompilerOptions?:
    | ((signal: AbortSignal) => Promise<string | undefined>)
    | undefined;
  readonly language?: Language | undefined;
  readonly samples: readonly SampleTest[];
  readonly limits: ResourceLimits;
  readonly problemId: ProblemId;
};

type FallbackEditorProps = {
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly readOnly?: boolean;
  readonly embedded?: boolean;
  readonly onSubmit?: () => void;
};

const FallbackTextareaEditor = ({
  embedded = false,
  onChange,
  onSubmit,
  readOnly = false,
  value,
}: FallbackEditorProps): JSX.Element => (
  <textarea
    aria-label="Редактор кода"
    className={`w-full flex-1 resize-none border-0 bg-card p-4 font-mono text-footnote leading-[22px] text-ink outline-none ${embedded ? "min-h-[260px]" : "min-h-0"}`}
    onChange={(event) => {
      onChange(event.target.value);
    }}
    onKeyDown={(event) => {
      if (event.key !== "Enter" || !event.shiftKey || (!event.ctrlKey && !event.metaKey)) {
        return;
      }
      event.preventDefault();
      onSubmit?.();
    }}
    placeholder="Введи решение…"
    readOnly={readOnly}
    spellCheck={false}
    value={value}
  />
);

const FallbackLocalPanel = ({
  samples,
}: {
  readonly samples: readonly SampleTest[];
}): JSX.Element => (
  <div className="flex min-h-0 flex-1 flex-col">
    <div className="flex h-11 flex-none items-center border-b border-rule px-5 text-footnote font-semibold text-muted">
      Примеры <span className="ml-1.5 font-normal text-faint">{samples.length}</span>
    </div>
    <div className="min-h-0 flex-1 overflow-auto px-5 py-4">
      {samples.length === 0 ? (
        <p className="m-0 text-footnote text-faint">Примеры ввода и вывода не указаны.</p>
      ) : (
        <div className="flex flex-col gap-3">
          {samples.map((sample, idx) => (
            // eslint-disable-next-line @eslint-react/no-array-index-key -- positional problem samples
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" key={idx}>
              <div className="rounded-md bg-wash2 px-3 py-2">
                <div className="mb-1 text-caption text-faint">{`Пример ${idx + 1} · Ввод`}</div>
                <pre className="m-0 overflow-x-auto font-mono text-caption text-ink">
                  {sample.input}
                </pre>
              </div>
              {sample.expected !== undefined && (
                <div className="rounded-md bg-wash2 px-3 py-2">
                  <div className="mb-1 text-caption text-faint">{`Пример ${idx + 1} · Вывод`}</div>
                  <pre className="m-0 overflow-x-auto font-mono text-caption text-ink">
                    {sample.expected}
                  </pre>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
    <div className="hidden min-h-9 flex-none flex-wrap items-center gap-x-5 border-t border-rule px-5 py-1.5 text-caption text-faint lg:flex">
      <span className="inline-flex items-center gap-1.5">
        <span>Отправить</span>
        <Kbd keys={SHORTCUTS.submit} />
      </span>
    </div>
  </div>
);

const EditorFileUpload = ({
  onLoaded,
}: {
  readonly onLoaded: (content: string) => void;
}): JSX.Element => {
  const generationRef = useRef(0);
  const [hasReadError, setHasReadError] = useState(false);

  useLayoutEffect(
    () => () => {
      generationRef.current += 1;
    },
    [],
  );

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    if (file === undefined) {
      return;
    }
    const generation = ++generationRef.current;
    setHasReadError(false);
    let content: string;
    try {
      content = await file.text();
    } catch {
      if (generation === generationRef.current) {
        setHasReadError(true);
      }
      return;
    }
    if (generation === generationRef.current) {
      onLoaded(content.replaceAll("\r\n", "\n"));
    }
  };

  return (
    <div className="flex flex-none items-center gap-2">
      <label
        className="relative flex h-8 flex-none cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-footnote text-muted not-disabled:hover:bg-wash"
        title="Загрузить файл"
      >
        <Clip size={15} />
        <span className="hidden sm:inline">Загрузить</span>
        <input
          aria-label="Загрузить файл"
          className="absolute size-px opacity-0"
          onChange={handleFileChange}
          type="file"
        />
      </label>
      {hasReadError && (
        <span className="text-caption text-bad" role="alert">
          Не удалось прочитать файл
        </span>
      )}
    </div>
  );
};

export type WorkspaceEditorCardProps = {
  readonly languages: readonly Language[];
  readonly selectedLangId?: LanguageId | undefined;
  readonly onSelectLang: (id: LanguageId) => void;
  readonly code: string;
  readonly onCodeChange: (value: string) => void;
  readonly draftKey: string;
  readonly submittable: boolean;
  readonly sending: boolean;
  readonly justSent: boolean;
  readonly canSubmit: boolean;
  readonly blockingNotice: null | string;
  readonly submitError: unknown;
  readonly onSubmit: () => void;
  readonly onCheckRuns: () => void;
  readonly onDismissSubmitError: () => void;
  readonly embedded?: boolean;
  readonly renderEditor?: ((props: WorkspaceEditorSlotProps) => ReactNode) | undefined;
};

/** Code editor panel with language selector, file upload, submit controls, and pluggable editor slot. */
export const WorkspaceEditorCard = ({
  blockingNotice,
  canSubmit,
  code,
  draftKey,
  embedded = false,
  justSent,
  languages,
  onCheckRuns,
  onCodeChange,
  onDismissSubmitError,
  onSelectLang,
  onSubmit,
  renderEditor,
  selectedLangId,
  sending,
  submitError,
  submittable,
}: WorkspaceEditorCardProps): JSX.Element => {
  const activeLanguage = languages.find((item) => item.id === selectedLangId) ?? languages[0];
  const editorProps: WorkspaceEditorSlotProps = {
    value: code,
    onChange: onCodeChange,
    draftKey,
    embedded,
    onSubmit,
    ...(activeLanguage !== undefined && { language: activeLanguage }),
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-rule bg-card">
      <div className="flex min-h-11 flex-none flex-wrap items-center gap-2 border-b border-rule px-4 py-1.5">
        <LangPicker
          languages={languages}
          onChange={onSelectLang}
          {...(selectedLangId !== undefined && { value: selectedLangId })}
        />
        <div className="flex-1" />
        <EditorFileUpload key={draftKey} onLoaded={onCodeChange} />
        <SubmitButtonGroup
          blockingNotice={blockingNotice}
          canSubmit={canSubmit}
          justSent={justSent}
          onSubmit={onSubmit}
          sending={sending}
          submittable={submittable}
        />
      </div>
      <SubmitErrorBanner
        error={submitError}
        onCheckRuns={onCheckRuns}
        onDismiss={onDismissSubmitError}
      />
      {renderEditor === undefined ? (
        <FallbackTextareaEditor
          embedded={embedded}
          onChange={onCodeChange}
          onSubmit={onSubmit}
          value={code}
        />
      ) : (
        renderEditor(editorProps)
      )}
    </div>
  );
};

export type WorkspaceBottomCardProps = {
  readonly slotProps: WorkspaceLocalRunSlotProps;
  readonly renderLocalRun?: ((props: WorkspaceLocalRunSlotProps) => ReactNode) | undefined;
};

export const WorkspaceBottomCard = ({
  renderLocalRun,
  slotProps,
}: WorkspaceBottomCardProps): JSX.Element => (
  <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-rule bg-card">
    {renderLocalRun === undefined ? (
      <FallbackLocalPanel samples={slotProps.samples} />
    ) : (
      renderLocalRun(slotProps)
    )}
  </div>
);
