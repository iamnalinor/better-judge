import type { JSX } from "react";

import type {
  ContestSession,
  DeadlineFailure,
  DeadlineNote,
  DeadlinePublication,
} from "@better-judge/contract";

import { localizeDiagnostic } from "../../app/safe-error.ts";
import { type Messages, useMessages } from "../../i18n/messages.ts";
import { Tip } from "../../kit/overlays/tooltip.tsx";
import { Info } from "../../kit/primitives/icons.tsx";
import { formatElapsedAgo } from "./format.ts";

/** Check before filtering by variant or problem. A judge deadline suppresses the course fallback. */
export const visiblePublication = (
  publication: ContestSession["publication"],
  notes: readonly DeadlineNote[] | undefined,
): DeadlinePublication | undefined =>
  notes === undefined || notes.some((note) => note.publication === undefined)
    ? undefined
    : publication?.snapshot()?.deadline;

const cause = (m: Messages, reason: DeadlineFailure): string => {
  switch (reason.kind) {
    case "http": {
      return m.courseStatus(reason.status);
    }
    case "timeout": {
      return m.courseTimeout(m.number(reason.timeoutMs / 1000, 1));
    }
    case "network": {
      return m.courseFailure(localizeDiagnostic(reason.message, m));
    }
    case "date": {
      return m.courseDate;
    }
    case "structure": {
      return m.courseStructure;
    }
    case "absent": {
      return m.courseGroup;
    }
  }
};

const explanation = (m: Messages, state: DeadlinePublication, now: number): string | undefined => {
  if (state.kind === "unknown") {
    return m.verifyDeadline(cause(m, state.reason));
  }
  if (!state.stale) {
    return;
  }
  const elapsed =
    now - state.confirmedAt < 60_000 ? m.justNow : formatElapsedAgo(state.confirmedAt, now, m);
  const text = state.kind === "date" ? m.lastKnown(elapsed) : m.lastNone(elapsed);
  return `${text} ${cause(m, state.reason)}`;
};

export const DeadlineInfo = ({
  state,
  now,
  inList = false,
}: {
  readonly state: DeadlinePublication | undefined;
  readonly now: number;
  readonly inList?: boolean;
}): JSX.Element | null => {
  const m = useMessages();
  const label = state === undefined ? undefined : explanation(m, state, now);
  if (label === undefined) {
    return null;
  }
  return (
    <Tip
      className={
        inList ? "inline-flex shrink-0 md:order-first md:mb-1 md:self-end" : "inline-flex shrink-0"
      }
      label={label}
      renderTrigger={(props) => (
        <button
          {...props}
          aria-label={state?.kind === "unknown" ? m.whyUnknown : m.whyUnconfirmed}
          className={`relative z-10 flex size-4 cursor-pointer rounded-full text-faint after:absolute after:top-1/2 after:left-1/2 after:size-11 after:-translate-1/2 hover:text-ink ${inList ? "max-md:after:top-3 max-md:after:left-full max-md:after:h-9 md:after:left-0" : ""}`}
          type="button"
        >
          <Info />
        </button>
      )}
    />
  );
};
