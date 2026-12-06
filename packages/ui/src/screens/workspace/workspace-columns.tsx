import { type JSX, type ReactNode, useCallback, useState } from "react";

import type { ContestRef, LanguageId, ProblemId, RunId } from "@better-judge/contract";

import type { LangCompileOptionsConfig } from "./lang-picker.tsx";
import type { WorkspaceTabState } from "./workspace-route.ts";

import { useContestApp, useSession } from "../../app/contest-app-provider.tsx";
import {
  buildCompileSettingsKey,
  loadCompileOverride,
  saveCompileOverride,
} from "./compiler-settings.ts";
import { formatBlockingDeadlineNotice } from "./deadline-helpers.tsx";
import { useSubmitAction, type WorkspaceModel } from "./use-workspace-state.ts";
import {
  WorkspaceBottomCard,
  WorkspaceEditorCard,
  type WorkspaceEditorSlotProps,
  type WorkspaceLocalRunSlotProps,
} from "./workspace-editor-pane.tsx";
import { WorkspaceStatementPane } from "./workspace-statement-pane.tsx";

type WorkspaceEditorColumnProps = {
  readonly contestRef: ContestRef;
  readonly isWide: boolean;
  readonly model: WorkspaceModel;
  readonly onAfterSubmit: (runId: RunId) => void;
  readonly onCheckRuns: () => void;
  readonly renderEditor: ((props: WorkspaceEditorSlotProps) => ReactNode) | undefined;
  readonly renderLocalRun: ((props: WorkspaceLocalRunSlotProps) => ReactNode) | undefined;
};

const editorCard = ({
  activeProblemId,
  compileOptions,
  isWide,
  model,
  onCheckRuns,
  renderEditor,
  submit,
}: Pick<WorkspaceEditorColumnProps, "isWide" | "model" | "onCheckRuns" | "renderEditor"> & {
  readonly activeProblemId: ProblemId;
  readonly compileOptions: LangCompileOptionsConfig;
  readonly submit: ReturnType<typeof useSubmitAction>;
}): JSX.Element => {
  const { adjustedNow, availableLanguages, draft, draftKey, hasDeadlines, selectedLangId } = model;
  const { isJustSent, mutation } = submit;
  const isSubmittable = model.problemQuery.data?.submittable ?? false;
  const blockingNotice = hasDeadlines
    ? formatBlockingDeadlineNotice(model.deadlinesQuery.data ?? [], activeProblemId, adjustedNow)
    : null;
  const canSubmit =
    selectedLangId !== undefined &&
    isSubmittable &&
    draft.code.trim().length > 0 &&
    !mutation.isPending;

  return (
    <WorkspaceEditorCard
      blockingNotice={blockingNotice}
      canSubmit={canSubmit}
      code={draft.code}
      compileOptions={compileOptions}
      draftKey={draftKey}
      embedded={!isWide}
      justSent={isJustSent}
      languages={availableLanguages}
      onCheckRuns={() => {
        mutation.reset();
        onCheckRuns();
      }}
      onCodeChange={model.setCode}
      onDismissSubmitError={mutation.reset}
      onSelectLang={model.setLanguageId}
      onSubmit={() => {
        if (canSubmit) {
          mutation.mutate({
            problemId: activeProblemId,
            languageId: selectedLangId,
            source: draft.code,
          });
        }
      }}
      renderEditor={renderEditor}
      selectedLangId={selectedLangId}
      sending={mutation.isPending}
      submitError={mutation.isError ? mutation.error : null}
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
  contestRef: ContestRef,
  languageId: LanguageId | undefined,
): WorkspaceLocalRunSlotProps["loadPublishedCompilerOptions"] {
  const loadByLang = useContestPublishedOptionsLoader(contestRef);
  const load = useCallback(
    async (signal: AbortSignal) =>
      languageId === undefined || loadByLang === undefined
        ? undefined
        : await loadByLang(languageId, signal),
    [languageId, loadByLang],
  );
  return loadByLang === undefined || languageId === undefined ? undefined : load;
}

function useContestCompileOverrides(contestRef: ContestRef): {
  readonly getOverride: (langId: LanguageId) => null | string;
  readonly setOverride: (langId: LanguageId, next: null | string) => void;
} {
  const [overrides, setOverrides] = useState<Readonly<Record<string, null | string>>>({});

  const getOverride = useCallback(
    (langId: LanguageId): null | string => {
      const key = buildCompileSettingsKey(contestRef, langId);
      const cached = overrides[key];
      return cached === undefined ? loadCompileOverride(key) : cached;
    },
    [contestRef, overrides],
  );

  const setOverride = useCallback(
    (langId: LanguageId, next: null | string): void => {
      const key = buildCompileSettingsKey(contestRef, langId);
      saveCompileOverride(key, next);
      setOverrides((prev) => ({ ...prev, [key]: next }));
    },
    [contestRef],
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

export const useWorkspaceEditorColumn = (
  props: WorkspaceEditorColumnProps,
): { readonly editorCard: ReactNode; readonly bottomCard: ReactNode } => {
  const { contestRef, model, onAfterSubmit, renderLocalRun } = props;
  const { activeProblemId, selectedLangId, user } = model;
  const loadPublishedByLang = useContestPublishedOptionsLoader(contestRef);
  const rawLoadPublishedCompilerOptions = usePublishedCompilerOptions(contestRef, selectedLangId);
  const { getOverride, setOverride } = useContestCompileOverrides(contestRef);
  const manualOverride = selectedLangId === undefined ? null : getOverride(selectedLangId);
  const submit = useSubmitAction({
    contestRef,
    onSubmitted: onAfterSubmit,
    ...(activeProblemId !== undefined && { activeProblemId }),
    ...(user !== undefined && { userId: user.id }),
  });
  if (activeProblemId === undefined) {
    return { editorCard: null, bottomCard: null };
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
    setOverride,
    loadPublished: loadPublishedByLang,
  };
  return {
    editorCard: editorCard({ ...props, activeProblemId, compileOptions, submit }),
    bottomCard: (
      <WorkspaceBottomCard
        manualOverride={manualOverride}
        rawLoadPublishedCompilerOptions={rawLoadPublishedCompilerOptions}
        renderLocalRun={renderLocalRun}
        slotProps={slotProps}
      />
    ),
  };
};

export const WorkspaceStatement = ({
  contestRef,
  model,
  tabs,
  width,
}: {
  readonly contestRef: ContestRef;
  readonly model: WorkspaceModel;
  readonly tabs: WorkspaceTabState;
  readonly width?: number;
}): JSX.Element => {
  const app = useContestApp();
  const { activeProblemId, problemRunsQuery, statusQuery } = model;
  const loadAttachment = useCallback(
    async (file: string, signal?: AbortSignal): Promise<Blob> => {
      if (activeProblemId === undefined) {
        throw new Error("Cannot load attachment without an active problem");
      }
      return await app.runWithSession(
        contestRef,
        async (active, sig) => await active.attachment(activeProblemId, file, sig),
        { retryOnSessionExpired: true, ...(signal !== undefined && { signal }) },
      );
    },
    [activeProblemId, app, contestRef],
  );

  return (
    <WorkspaceStatementPane
      adjustedNow={model.adjustedNow}
      areRunsPending={problemRunsQuery.isPending}
      contestRef={contestRef}
      deadlineNotes={model.hasDeadlines ? (model.deadlinesQuery.data ?? []) : []}
      editorCode={model.draft.code}
      hasDeadlines={model.hasDeadlines}
      isStatementPending={model.statementQuery.isPending || model.problemQuery.isPending}
      languages={statusQuery.data?.languages ?? []}
      leftTab={tabs.leftTab}
      loadAttachment={loadAttachment}
      onChangeLeftTab={(tab) => {
        tabs.updateTabUrl(tab, null, true);
      }}
      onRetryStatement={() => {
        void model.statementQuery.refetch();
      }}
      onSelectRun={(id) => {
        tabs.updateTabUrl("subs", id);
      }}
      openRunId={tabs.openRunId}
      phase={statusQuery.data?.phase}
      problemDetails={model.problemQuery.data}
      problemRuns={problemRunsQuery.data ?? []}
      problemSummary={model.activeProblemSummary}
      runsError={
        problemRunsQuery.isError
          ? {
              error: problemRunsQuery.error,
              retry: () => {
                void problemRunsQuery.refetch();
              },
            }
          : undefined
      }
      statement={model.statementQuery.data}
      statementError={model.statementQuery.isError ? model.statementQuery.error : null}
      width={width}
    />
  );
};
