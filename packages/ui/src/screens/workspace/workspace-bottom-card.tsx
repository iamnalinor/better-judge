import type { JSX, ReactNode, RefObject } from "react";

import type { WorkspaceRunControls } from "../../local-run/workspace-run-tabs.tsx";
import type { WorkspaceLocalRunSlotProps } from "./workspace-editor-pane.tsx";

import { LocalRunPanel } from "../../local-run/local-run-panel.tsx";

type WorkspaceBottomCardProps = {
  readonly slotProps: WorkspaceLocalRunSlotProps;
  readonly manualOverride: null | string;
  readonly onRunningChange: (isRunning: boolean) => void;
  readonly draftKey: string;
  readonly controls: RefObject<null | WorkspaceRunControls>;
  readonly rawLoadPublishedCompilerOptions?:
    | ((signal: AbortSignal) => Promise<string | undefined>)
    | undefined;
  readonly renderLocalRun?: ((props: WorkspaceLocalRunSlotProps) => ReactNode) | undefined;
};

export const WorkspaceBottomCard = ({
  controls,
  draftKey,
  manualOverride,
  onRunningChange,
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
        onRunningChange={onRunningChange}
        problemId={slotProps.problemId}
        samples={slotProps.samples}
        showWithoutRunner
        source={slotProps.code}
        workspaceControls={controls}
        workspaceDraftKey={draftKey}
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
