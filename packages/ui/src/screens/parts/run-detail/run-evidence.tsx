import type { JSX } from "react";

import type { ContestRef, RunDetails } from "@better-judge/contract";

import { useMessages } from "../../../i18n/messages.ts";
import { CompilerLog } from "./compiler-log.tsx";
import { ProtocolSection } from "./protocol-section.tsx";

export type RunEvidenceProps = {
  readonly contestRef: ContestRef;
  readonly run: RunDetails;
  readonly size: "page" | "panel";
  readonly onJumpLine?: (line: number) => void;
};

/** Displays testing protocol (if allowed by protocolDepth) and compiler log. */
export const RunEvidence = ({
  contestRef,
  onJumpLine,
  run,
  size,
}: RunEvidenceProps): JSX.Element => {
  const m = useMessages();
  const isPage = size === "page";
  const headingClass = isPage
    ? "m-0 mb-3 text-body font-semibold"
    : "m-0 mb-2 text-footnote font-semibold text-muted";

  return (
    <>
      <ProtocolSection contestRef={contestRef} key={run.id} run={run} size={size} />
      {run.compilerLog !== undefined && run.compilerLog.length > 0 && (
        <section>
          <h2 className={headingClass}>{m.compilerOutput}</h2>
          <CompilerLog
            isPage={isPage}
            log={run.compilerLog}
            {...(onJumpLine !== undefined && { onJumpLine })}
          />
        </section>
      )}
    </>
  );
};
