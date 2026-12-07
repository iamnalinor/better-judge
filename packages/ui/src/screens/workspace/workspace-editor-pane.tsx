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
import { Clip, Play } from "../../kit/primitives/icons.tsx";
import { IS_MAC, keysText, SHORTCUTS } from "../../kit/primitives/kbd.tsx";
import { type LangCompileOptionsConfig, LangPicker } from "./lang-picker.tsx";
import { SubmitButtonGroup, SubmitErrorBanner } from "./submit-section.tsx";
import { MobileEditorDock } from "./workspace-mobile-dock.tsx";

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
  onRun,
  onAddTest,
}: {
  readonly code: string;
  readonly embedded: boolean;
  readonly language?: Language | undefined;
  readonly onCodeChange: (value: string) => void;
  readonly onSubmit: () => void;
  readonly onRun?: (() => void) | undefined;
  readonly onAddTest?: (() => void) | undefined;
}): JSX.Element => (
  <div
    className="flex min-h-0 flex-1 flex-col"
    onKeyDownCapture={(event) => {
      const isMod = IS_MAC ? event.metaKey : event.ctrlKey;
      const isAddTest =
        event.key.toLowerCase() === "n" && event.ctrlKey && (IS_MAC || event.altKey);
      let action: (() => void) | undefined;
      if (isAddTest) {
        action = onAddTest;
      } else if (isMod && event.key === "Enter") {
        action = event.shiftKey ? onSubmit : onRun;
      }
      if (action === undefined) {
        return;
      }
      event.preventDefault();
      action();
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
  tall = false,
}: {
  readonly onLoaded: (content: string) => void;
  readonly tall?: boolean;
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
        className={`relative flex flex-none cursor-pointer items-center gap-1.5 rounded-md px-2.5 not-disabled:hover:bg-wash ${tall ? "h-11 min-w-11 justify-center border border-rule bg-card text-subhead text-ink sm:px-3.5" : "h-8 text-footnote text-muted"}`}
        title="Загрузить файл"
      >
        <Clip size={tall ? 16 : 15} />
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
  readonly mobileStatus?: ReactNode;
  readonly onDismissSubmitError: () => void;
  readonly onRun?: (() => void) | undefined;
  readonly onAddTest?: (() => void) | undefined;
  readonly embedded?: boolean;
  readonly renderEditor?: ((props: WorkspaceEditorSlotProps) => ReactNode) | undefined;
  readonly compileOptions?: LangCompileOptionsConfig;
};

const EditorActions = ({
  blockingNotice,
  canSubmit,
  embedded = false,
  justSent,
  onRun,
  onSubmit,
  sending,
  submittable,
}: Pick<
  WorkspaceEditorCardProps,
  | "blockingNotice"
  | "canSubmit"
  | "embedded"
  | "justSent"
  | "onRun"
  | "onSubmit"
  | "sending"
  | "submittable"
>): JSX.Element => {
  return (
    <>
      {onRun !== undefined && (
        <button
          aria-label="Запустить"
          className={`bj-press flex flex-none items-center gap-1.5 rounded-md border border-rule bg-card px-2.5 whitespace-nowrap hover:bg-wash ${embedded ? "h-11 min-w-11 justify-center text-subhead sm:px-3.5" : "h-8 text-footnote @min-[440px]:px-3"}`}
          onClick={onRun}
          title={keysText(SHORTCUTS.run)}
          type="button"
        >
          <Play size={14} />
          <span className={embedded ? "hidden sm:inline" : undefined}>Запустить</span>
        </button>
      )}
      <SubmitButtonGroup
        blockingNotice={blockingNotice}
        canSubmit={canSubmit}
        justSent={justSent}
        onSubmit={onSubmit}
        sending={sending}
        submittable={submittable}
        tall={embedded}
      />
    </>
  );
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
  mobileStatus,
  onAddTest,
  onCheckRuns,
  onCodeChange,
  onDismissSubmitError,
  onSelectLang,
  onSubmit,
  onRun,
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

  const actions = (
    <EditorActions
      {...{ blockingNotice, canSubmit, embedded, justSent, onRun, onSubmit, sending, submittable }}
    />
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-rule bg-card">
      <div className="@container flex h-11 flex-none items-center gap-1.5 border-b border-rule pr-2 pl-4 @min-[440px]:gap-2 @min-[440px]:pl-5">
        <LangPicker
          languages={languages}
          onChange={onSelectLang}
          {...(compileOptions !== undefined && { compileOptions })}
          {...(selectedLangId !== undefined && { value: selectedLangId })}
        />
        <div className="flex-1" />
        {!embedded && <EditorFileUpload key={draftKey} onLoaded={onCodeChange} />}
        {!embedded && actions}
      </div>
      {embedded && (
        <MobileEditorDock status={mobileStatus}>
          <EditorFileUpload key={draftKey} onLoaded={onCodeChange} tall />
          {actions}
        </MobileEditorDock>
      )}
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
          onAddTest={onAddTest}
          onCodeChange={onCodeChange}
          onRun={onRun}
          onSubmit={onSubmit}
        />
      ) : (
        renderEditor(editorProps)
      )}
    </div>
  );
};
