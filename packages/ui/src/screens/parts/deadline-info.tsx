import type { JSX } from "react";

import type {
  ContestSession,
  DeadlineFailure,
  DeadlineNote,
  DeadlinePublication,
} from "@better-judge/contract";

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

const seconds = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 });

const cause = (reason: DeadlineFailure): string => {
  switch (reason.kind) {
    case "http": {
      return `Страница курса недоступна: HTTP ${reason.status}`;
    }
    case "timeout": {
      return `Страница курса не ответила за ${seconds.format(reason.timeoutMs / 1000)} с`;
    }
    case "network": {
      return `Страница курса недоступна: ${reason.message}`;
    }
    case "date": {
      return "На странице курса не распознана дата";
    }
    case "structure": {
      return "Не удалось разобрать страницу курса";
    }
    case "absent": {
      return "Не удалось определить твою группу на странице курса";
    }
  }
};

const explanation = (state: DeadlinePublication, now: number): string | undefined => {
  if (state.kind === "unknown") {
    return `Не удалось уточнить дедлайн. ${cause(state.reason)}`;
  }
  if (!state.stale) {
    return;
  }
  const elapsed =
    now - state.confirmedAt < 60_000 ? "только что" : formatElapsedAgo(state.confirmedAt, now);
  const text =
    state.kind === "date"
      ? `Показан последний известный дедлайн, проверен ${elapsed}.`
      : `Дедлайна не было при последней проверке ${elapsed}.`;
  return `${text} ${cause(state.reason)}`;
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
  const label = state === undefined ? undefined : explanation(state, now);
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
          aria-label={
            state?.kind === "unknown"
              ? "Почему дедлайн неизвестен"
              : "Почему дедлайн не подтверждён"
          }
          className={`relative z-10 flex size-4 cursor-pointer rounded-full text-faint after:absolute after:top-1/2 after:left-1/2 after:size-11 after:-translate-1/2 hover:text-ink ${inList ? "max-md:after:top-3 max-md:after:left-full max-md:after:h-9 md:after:left-0" : ""}`}
          type="button"
        >
          <Info />
        </button>
      )}
    />
  );
};
