import type { JSX, ReactNode } from "react";

import type {
  ContestRef,
  Language,
  LanguageId,
  ProblemId,
  ResourceLimits,
  SampleTest,
} from "@better-judge/contract";

import type { ErrorCopy } from "../parts/error-view.ts";

import { CodeEditor } from "../../editor/code-editor.tsx";
import { Play, Spinner, Stop } from "../../kit/primitives/icons.tsx";
import { IS_MAC, keysText, SHORTCUTS } from "../../kit/primitives/kbd.tsx";
import { EditorFileUpload, useLoadedFile } from "./editor-file-upload.tsx";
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
  draftKey,
  embedded,
  language,
  onCodeChange,
  onSubmit,
  onRun,
  onAddTest,
}: {
  readonly code: string;
  readonly draftKey: string;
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
      draftKey={draftKey}
      embedded={embedded}
      language={resolveEditorLanguage(language)}
      onChange={onCodeChange}
      value={code}
    />
  </div>
);

export type WorkspaceEditorCardProps = {
  readonly languages: readonly Language[];
  readonly selectedLangId?: LanguageId | undefined;
  readonly onSelectLang: (id: LanguageId, code?: string) => void;
  readonly code: string;
  readonly onCodeChange: (value: string) => void;
  readonly draftKey: string;
  readonly submittable: boolean;
  readonly running: boolean;
  readonly sending: boolean;
  readonly justSent: boolean;
  readonly canSubmit: boolean;
  readonly blockingNotice: null | string;
  readonly submitError: ErrorCopy | null;
  readonly onSubmit: () => void;
  readonly onCheckRuns: () => void;
  readonly mobileStatus?: ReactNode;
  readonly onDismissSubmitError: () => void;
  readonly onRun?: (() => void) | undefined;
  readonly onStop?: (() => void) | undefined;
  readonly onAddTest?: (() => void) | undefined;
  readonly embedded?: boolean;
  readonly renderEditor?: ((props: WorkspaceEditorSlotProps) => ReactNode) | undefined;
  readonly compileOptions?: LangCompileOptionsConfig;
};

const LocalRunButton = ({
  embedded,
  onRun,
  onStop,
  running,
}: Pick<WorkspaceEditorCardProps, "onStop" | "running"> & {
  readonly embedded: boolean;
  readonly onRun: () => void;
}): JSX.Element => {
  const isStop = running && onStop !== undefined;
  const label = isStop ? "Остановить" : "Запустить";
  const Icon = isStop ? Stop : Play;
  const isWaiting = running && !isStop;
  return (
    <button
      aria-busy={isWaiting}
      aria-label={label}
      className={`bj-press flex flex-none items-center gap-1.5 rounded-md border border-rule bg-card px-2.5 whitespace-nowrap hover:bg-wash ${embedded ? "h-11 min-w-11 justify-center text-subhead sm:px-3.5" : "h-8 text-footnote @min-[440px]:px-3"}`}
      disabled={isWaiting}
      onClick={isStop ? onStop : onRun}
      title={isStop ? label : keysText(SHORTCUTS.run)}
      type="button"
    >
      {isWaiting ? <Spinner size={14} /> : <Icon size={14} />}
      <span className={embedded ? "hidden sm:inline" : undefined}>{label}</span>
    </button>
  );
};

const EditorActions = ({
  blockingNotice,
  canSubmit,
  embedded = false,
  justSent,
  onRun,
  onStop,
  onSubmit,
  running,
  sending,
  submittable,
}: Pick<
  WorkspaceEditorCardProps,
  | "blockingNotice"
  | "canSubmit"
  | "embedded"
  | "justSent"
  | "onRun"
  | "onStop"
  | "onSubmit"
  | "running"
  | "sending"
  | "submittable"
>): JSX.Element => {
  return (
    <>
      {onRun !== undefined && (
        <LocalRunButton embedded={embedded} onRun={onRun} onStop={onStop} running={running} />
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
  code,
  compileOptions,
  draftKey,
  embedded = false,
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
  submitError,
  ...actionProps
}: WorkspaceEditorCardProps): JSX.Element => {
  const activeLanguage = languages.find((item) => item.id === selectedLangId) ?? languages[0];
  const handleLoaded = useLoadedFile({ activeLanguage, languages, onCodeChange, onSelectLang });

  const actions = (
    <EditorActions {...actionProps} embedded={embedded} onRun={onRun} onSubmit={onSubmit} />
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
        {!embedded && <EditorFileUpload key={draftKey} onLoaded={handleLoaded} />}
        {!embedded && actions}
      </div>
      {embedded && (
        <MobileEditorDock status={mobileStatus}>
          <EditorFileUpload key={draftKey} onLoaded={handleLoaded} tall />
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
          draftKey={draftKey}
          embedded={embedded}
          language={activeLanguage}
          onAddTest={onAddTest}
          onCodeChange={onCodeChange}
          onRun={onRun}
          onSubmit={onSubmit}
        />
      ) : (
        renderEditor({
          value: code,
          onChange: onCodeChange,
          draftKey,
          embedded,
          onSubmit,
          ...(activeLanguage !== undefined && { language: activeLanguage }),
        })
      )}
    </div>
  );
};
