import { type DeadlineNote, problemId } from "@better-judge/contract";

import type { Tweaks } from "./tweaks.ts";
import type { MockContest } from "./world.ts";

export const DAY_MS = 86_400_000;

const SPECIAL_OFFSETS: Record<Exclude<Tweaks["deadline"], "open">, number> = {
  closed: -1000,
  day: 34_887_000,
  hour: 2_832_000,
};

export const closingTime = (
  contest: MockContest,
  timeline: { readonly offset: number; readonly scenarioStartedAt: number },
  scenario: Tweaks["deadline"],
): number =>
  scenario !== "open" && contest.id === "2401"
    ? timeline.scenarioStartedAt + SPECIAL_OFFSETS[scenario]
    : contest.endsAt + timeline.offset;

export const deadlineNotes = (
  endsAt: number,
  origin: number,
  contest: MockContest,
): readonly DeadlineNote[] => {
  const softProblem = contest.problems.find(({ no }) => no === 13) ?? contest.problems[0];
  return [
    {
      title: "Дедлайн",
      at: endsAt,
      blocksSubmission: true,
      note: "Посылки больше не принимаются после этого срока.",
    },
    {
      title: "Мягкий дедлайн",
      at: Math.min(origin + DAY_MS, endsAt - 1000),
      note: "После этого срока решение считается сданным с опозданием.",
      ...(softProblem !== undefined && { problemId: problemId(String(softProblem.no)) }),
    },
    {
      title: "Первый срок сдачи",
      at: Math.min(origin - DAY_MS, endsAt - DAY_MS),
      note: "Срок сдачи без штрафа.",
    },
  ];
};
