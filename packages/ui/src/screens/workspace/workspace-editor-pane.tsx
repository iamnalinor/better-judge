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

import { CodeEditor } from "../../editor/code-editor.tsx";
import { Clip } from "../../kit/primitives/icons.tsx";
import { LocalRunPanel } from "../../local-run/local-run-panel.tsx";
import { type LangCompileOptionsConfig, LangPicker } from "./lang-picker.tsx";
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
  readonly manualCompilerOptions?: string | undefined;
  readonly language?: Language | undefined;
  readonly samples: readonly SampleTest[];
  readonly limits: ResourceLimits;
  readonly problemId: ProblemId;
};

const resolveEditorLanguage = (language: Language | undefined): string =>
  language?.toolchain?.family ?? language?.shortName ?? "plaintext";

const DefaultWorkspaceEditor = ({
  code,
  embedded,
  language,
  onCodeChange,
  onSubmit,
}: {
  readonly code: string;
  readonly embedded: boolean;
  readonly language?: Language | undefined;
  readonly onCodeChange: (value: string) => void;
  readonly onSubmit: () => void;
}): JSX.Element => (
  <div
    className="flex min-h-0 flex-1 flex-col"
    onKeyDownCapture={(event) => {
      if (event.key !== "Enter" || !event.shiftKey || (!event.ctrlKey && !event.metaKey)) {
        return;
      }
      event.preventDefault();
      onSubmit();
    }}
  >
    <CodeEditor
      ariaLabel="Редактор кода"
      className={embedded ? "min-h-[260px]" : "min-h-0"}
      language={resolveEditorLanguage(language)}
      onChange={onCodeChange}
      value={code}
    />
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
  readonly compileOptions?: LangCompileOptionsConfig;
};

/** Code editor panel with language selector, file upload, submit controls, and pluggable editor slot. */
export const WorkspaceEditorCard = ({
  blockingNotice,
  canSubmit,
  code,
  compileOptions,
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
          {...(compileOptions !== undefined && { compileOptions })}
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
        <DefaultWorkspaceEditor
          code={code}
          embedded={embedded}
          language={activeLanguage}
          onCodeChange={onCodeChange}
          onSubmit={onSubmit}
        />
      ) : (
        renderEditor(editorProps)
      )}
    </div>
  );
};

export type WorkspaceBottomCardProps = {
  readonly slotProps: WorkspaceLocalRunSlotProps;
  readonly manualOverride: null | string;
  readonly rawLoadPublishedCompilerOptions?:
    | ((signal: AbortSignal) => Promise<string | undefined>)
    | undefined;
  readonly renderLocalRun?: ((props: WorkspaceLocalRunSlotProps) => ReactNode) | undefined;
};

export const WorkspaceBottomCard = ({
  manualOverride,
  rawLoadPublishedCompilerOptions,
  renderLocalRun,
  slotProps,
}: WorkspaceBottomCardProps): JSX.Element => (
  <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-rule bg-card">
    {renderLocalRun === undefined ? (
      <LocalRunPanel
        embedded
        language={slotProps.language}
        limits={slotProps.limits}
        problemId={slotProps.problemId}
        samples={slotProps.samples}
        showWithoutRunner
        source={slotProps.code}
        {...(slotProps.contestRef !== undefined && { contestRef: slotProps.contestRef })}
        {...(rawLoadPublishedCompilerOptions !== undefined && {
          loadPublishedCompilerOptions: rawLoadPublishedCompilerOptions,
        })}
        {...(manualOverride !== null && { manualCompilerOptions: manualOverride })}
      />
    ) : (
      renderLocalRun(slotProps)
    )}
  </div>
);
