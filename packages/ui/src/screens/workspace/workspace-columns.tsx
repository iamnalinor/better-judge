import { type JSX, type ReactNode, useCallback, useState } from "react";

import type {
  AppliedCompileOptions,
  ContestRef,
  LanguageId,
  ProblemId,
  RunId,
} from "@better-judge/contract";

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
  renderCompileSettingsTrigger,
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
  compileOptionsControl,
  isWide,
  model,
  onCheckRuns,
  renderEditor,
  submit,
}: Pick<WorkspaceEditorColumnProps, "isWide" | "model" | "onCheckRuns" | "renderEditor"> & {
  readonly activeProblemId: ProblemId;
  readonly compileOptionsControl: ReactNode;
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
      compileOptionsControl={compileOptionsControl}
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

function usePublishedCompilerOptions(
  contestRef: ContestRef,
  languageId: LanguageId | undefined,
): WorkspaceLocalRunSlotProps["loadPublishedCompilerOptions"] {
  const app = useContestApp();
  const hasPublishedOptions = useSession(contestRef)?.compilerOptions !== undefined;
  const load = useCallback(
    async (signal: AbortSignal) =>
      await app.runWithSession(
        contestRef,
        async (session, active) => {
          const options = await session.compilerOptions?.load(active);
          return options?.find((option) => option.languageId === languageId)?.text;
        },
        { retryOnSessionExpired: true, signal },
      ),
    [app, contestRef, languageId],
  );
  return hasPublishedOptions && languageId !== undefined ? load : undefined;
}

const readStoredOverride = (storageKey: null | string): null | string =>
  storageKey === null ? null : loadCompileOverride(storageKey);

function usePersistedCompileOverride(
  contestRef: ContestRef,
  languageId: LanguageId | undefined,
): {
  readonly manualOverride: null | string;
  readonly setManualOverride: (next: null | string) => void;
} {
  const storageKey =
    languageId === undefined ? null : buildCompileSettingsKey(contestRef, languageId);
  const [record, setRecord] = useState<{
    readonly key: null | string;
    readonly value: null | string;
  }>(() => ({
    key: storageKey,
    value: readStoredOverride(storageKey),
  }));

  const manualOverride = record.key === storageKey ? record.value : readStoredOverride(storageKey);

  const setManualOverride = useCallback(
    (next: null | string): void => {
      if (storageKey !== null) {
        saveCompileOverride(storageKey, next);
      }
      setRecord({ key: storageKey, value: next });
    },
    [storageKey],
  );

  return { manualOverride, setManualOverride };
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
  const { activeProblemId, user } = model;
  const rawLoadPublishedCompilerOptions = usePublishedCompilerOptions(
    contestRef,
    model.selectedLangId,
  );
  const { manualOverride, setManualOverride } = usePersistedCompileOverride(
    contestRef,
    model.selectedLangId,
  );
  const compileScopeKey = JSON.stringify([
    contestRef.instance.origin,
    contestRef.contestId,
    model.selectedLangId ?? "",
    manualOverride,
  ]);
  const [lastRun, setLastRun] = useState<null | {
    readonly key: string;
    readonly compileOptions: AppliedCompileOptions | null;
  }>(null);
  const hasCurrentRun = lastRun !== null && lastRun.key === compileScopeKey;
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
  const compileOptionsControl = renderCompileSettingsTrigger({
    hasRunWithCurrentSetting: hasCurrentRun,
    language: model.selectedLanguage,
    lastApplied: hasCurrentRun ? lastRun.compileOptions : null,
    loadPublishedCompilerOptions: rawLoadPublishedCompilerOptions,
    manualOverride,
    onChangeOverride: setManualOverride,
  });
  return {
    editorCard: editorCard({ ...props, activeProblemId, compileOptionsControl, submit }),
    bottomCard: (
      <WorkspaceBottomCard
        manualOverride={manualOverride}
        onReport={(report) => {
          setLastRun({ key: compileScopeKey, compileOptions: report.compileOptions ?? null });
        }}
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
