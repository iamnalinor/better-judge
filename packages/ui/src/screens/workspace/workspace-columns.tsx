import { type JSX, type ReactNode, useCallback, useState } from "react";

import type {
  ContestRef,
  LanguageId,
  ProblemId,
  RunId,
  UserIdentity,
} from "@better-judge/contract";

import type { LangCompileOptionsConfig } from "./lang-picker.tsx";
import type { WorkspaceModel } from "./use-workspace-state.ts";

import { useContestApp, useSession } from "../../app/contest-app-provider.tsx";
import { useMessages } from "../../i18n/messages.ts";
import { isLanguageLocallyRunnable } from "../../local-run/local-run-model.ts";
import {
  buildCompileSettingsKey,
  loadCompileOverride,
  saveCompileOverride,
} from "./compiler-settings.ts";
import { formatBlockingDeadlineNotice } from "./deadline-helpers.tsx";
import { useSubmitAction } from "./use-submit-action.ts";
import { WorkspaceBottomCard } from "./workspace-bottom-card.tsx";
import {
  WorkspaceEditorCard,
  type WorkspaceEditorSlotProps,
  type WorkspaceLocalRunSlotProps,
} from "./workspace-editor-pane.tsx";
import { WorkspaceDockStatus } from "./workspace-mobile-dock.tsx";

type WorkspaceEditorColumnProps = {
  readonly contestRef: ContestRef;
  readonly isWide: boolean;
  readonly model: WorkspaceModel;
  readonly onAfterSubmit: (runId: RunId) => void;
  readonly onCheckRuns: () => void;
  readonly renderEditor: ((props: WorkspaceEditorSlotProps) => ReactNode) | undefined;
  readonly renderLocalRun: ((props: WorkspaceLocalRunSlotProps) => ReactNode) | undefined;
};

const EditorCard = ({
  activeProblemId,
  compileOptions,
  isWide,
  model,
  onAddTest,
  onRun,
  onStop,
  running,
  onCheckRuns,
  renderEditor,
  submit,
}: Pick<WorkspaceEditorColumnProps, "isWide" | "model" | "onCheckRuns" | "renderEditor"> & {
  readonly activeProblemId: ProblemId;
  readonly compileOptions: LangCompileOptionsConfig;
  readonly submit: ReturnType<typeof useSubmitAction>;
  readonly running: boolean;
  readonly onRun: (() => void) | undefined;
  readonly onStop: () => void;
  readonly onAddTest: (() => void) | undefined;
}): JSX.Element => {
  const m = useMessages();
  const { adjustedNow, availableLanguages, draft, draftKey, hasDeadlines, selectedLangId } = model;
  const isSubmittable = model.problemQuery.data?.submittable ?? false;
  const blockingNotice = hasDeadlines
    ? formatBlockingDeadlineNotice(model.deadlinesQuery.data ?? [], activeProblemId, {
        nowMs: adjustedNow,
        m,
      })
    : null;
  const canSubmit =
    selectedLangId !== undefined &&
    isSubmittable &&
    !model.isReadingFile &&
    draft.code.trim().length > 0 &&
    !submit.isJustSent &&
    !submit.isPending;

  return (
    <WorkspaceEditorCard
      blockingNotice={blockingNotice}
      canSubmit={canSubmit}
      code={draft.code}
      compileOptions={compileOptions}
      draftKey={draftKey}
      embedded={!isWide}
      justSent={submit.isJustSent}
      languages={availableLanguages}
      mobileStatus={
        <WorkspaceDockStatus model={model} onClick={onCheckRuns} sending={submit.isPending} />
      }
      onAddTest={onAddTest}
      onCheckRuns={() => {
        submit.reset();
        onCheckRuns();
      }}
      onCodeChange={model.setCode}
      onDismissSubmitError={submit.reset}
      onRun={onRun}
      onSelectLang={model.setLanguageId}
      onStop={onStop}
      onSubmit={() => {
        if (canSubmit) {
          submit.send({
            problemId: activeProblemId,
            languageId: selectedLangId,
            source: draft.code,
          });
        }
      }}
      onUploadFile={model.uploadFile}
      renderEditor={renderEditor}
      running={running}
      selectedLangId={selectedLangId}
      sending={submit.isPending}
      submitError={submit.error}
      submittable={isSubmittable}
    />
  );
};

function useContestPublishedOptionsLoader(
  contestRef: ContestRef,
): LangCompileOptionsConfig["loadPublished"] {
  const app = useContestApp();
  const hasPublishedOptions = useSession(contestRef)?.compilerOptions !== undefined;
  const load = useCallback(
    async (langId: LanguageId, signal: AbortSignal) =>
      await app.runWithSession(
        contestRef,
        async (session, active) => {
          const options = await session.compilerOptions?.load(active);
          return options?.find((option) => option.languageId === langId)?.text;
        },
        { retryOnSessionExpired: true, signal },
      ),
    [app, contestRef],
  );
  return hasPublishedOptions ? load : undefined;
}

function usePublishedCompilerOptions(
  loadByLang: LangCompileOptionsConfig["loadPublished"],
  languageId: LanguageId | undefined,
): WorkspaceLocalRunSlotProps["loadPublishedCompilerOptions"] {
  const load = useCallback(
    async (signal: AbortSignal) =>
      languageId === undefined || loadByLang === undefined
        ? undefined
        : await loadByLang(languageId, signal),
    [languageId, loadByLang],
  );
  return loadByLang === undefined || languageId === undefined ? undefined : load;
}

function useContestCompileOverrides(
  contestRef: ContestRef,
  user: undefined | UserIdentity,
): {
  readonly getOverride: (langId: LanguageId) => null | string;
  readonly setOverride: (langId: LanguageId, next: null | string) => void;
} {
  const userId = user?.id ?? "";
  const [overrides, setOverrides] = useState<Readonly<Record<string, null | string>>>({});

  const getOverride = useCallback(
    (langId: LanguageId): null | string => {
      const key = buildCompileSettingsKey(contestRef, langId, userId);
      const cached = overrides[key];
      return cached === undefined ? loadCompileOverride(key) : cached;
    },
    [contestRef, overrides, userId],
  );

  const setOverride = useCallback(
    (langId: LanguageId, next: null | string): void => {
      const key = buildCompileSettingsKey(contestRef, langId, userId);
      saveCompileOverride(key, next);
      setOverrides((prev) => ({ ...prev, [key]: next }));
    },
    [contestRef, userId],
  );

  return { getOverride, setOverride };
}

const buildLocalRunSlotProps = (params: {
  readonly activeProblemId: ProblemId;
  readonly contestRef: ContestRef;
  readonly manualOverride: null | string;
  readonly model: WorkspaceModel;
  readonly rawLoadPublished: WorkspaceLocalRunSlotProps["loadPublishedCompilerOptions"];
}): WorkspaceLocalRunSlotProps => {
  const { activeProblemId, contestRef, manualOverride, model, rawLoadPublished } = params;
  return {
    code: model.draft.code,
    contestRef,
    loadPublishedCompilerOptions: rawLoadPublished,
    ...(manualOverride !== null && { manualCompilerOptions: manualOverride }),
    samples: model.statementQuery.data?.samples ?? model.problemQuery.data?.samples ?? [],
    limits: model.problemQuery.data?.limits ?? {},
    problemId: activeProblemId,
    language: model.selectedLanguage,
  };
};

const LoadingCard = (): JSX.Element => (
  <div
    aria-busy="true"
    className="min-h-0 flex-1 overflow-hidden rounded-lg border border-rule bg-card p-5"
  >
    <div className="h-5 w-24 rounded-md bg-wash motion-safe:animate-pulse" />
  </div>
);

export const useWorkspaceEditorColumn = (
  props: WorkspaceEditorColumnProps,
): { readonly editorCard: ReactNode; readonly bottomCard: ReactNode } => {
  const { contestRef, model, onAfterSubmit, renderLocalRun } = props;
  const { activeProblemId, selectedLangId, user, isDeferred, controlsRef } = model;
  const { runner, toasts } = useContestApp();
  const [running, setRunning] = useState(false);
  const loadPublishedByLang = useContestPublishedOptionsLoader(contestRef);
  const rawLoadPublishedCompilerOptions = usePublishedCompilerOptions(
    loadPublishedByLang,
    selectedLangId,
  );
  const { getOverride, setOverride } = useContestCompileOverrides(contestRef, user);
  const manualOverride = selectedLangId === undefined ? null : getOverride(selectedLangId);
  const submit = useSubmitAction({
    contestRef,
    onSubmitted: onAfterSubmit,
    draftKey: model.draftKey,
    userId: user?.id,
  });
  if (activeProblemId === undefined || (isDeferred && model.problemQuery.isPending)) {
    return { editorCard: <LoadingCard />, bottomCard: <LoadingCard /> };
  }
  const slotProps = buildLocalRunSlotProps({
    activeProblemId,
    contestRef,
    manualOverride,
    model,
    rawLoadPublished: rawLoadPublishedCompilerOptions,
  });
  const compileOptions: LangCompileOptionsConfig = {
    getOverride,
    setOverride: (langId, next) => {
      const isChanged = langId === selectedLangId && next !== manualOverride;
      const wasStopped = isChanged && controlsRef.current?.stop() === true;
      setOverride(langId, next);
      if (wasStopped) {
        toasts.push({ title: (m) => m.stopped });
      }
    },
    loadPublished: loadPublishedByLang,
  };
  return {
    editorCard: (
      <EditorCard
        {...props}
        activeProblemId={activeProblemId}
        compileOptions={compileOptions}
        onAddTest={
          renderLocalRun === undefined
            ? () => {
                controlsRef.current?.addTest();
              }
            : undefined
        }
        onRun={
          renderLocalRun === undefined && isLanguageLocallyRunnable(runner, model.selectedLanguage)
            ? () => {
                controlsRef.current?.run();
              }
            : undefined
        }
        onStop={() => {
          controlsRef.current?.stop();
        }}
        running={running}
        submit={submit}
      />
    ),
    bottomCard: (
      <WorkspaceBottomCard
        controls={controlsRef}
        draftKey={model.draftKey}
        onRunningChange={setRunning}
        renderLocalRun={renderLocalRun}
        slotProps={slotProps}
      />
    ),
  };
};
