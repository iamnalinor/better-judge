import {
  type ContestSession,
  type DeadlineNote,
  formatMoscowDeadline,
  type ProblemId,
  type ProblemSummary,
  type StandingsFeature,
} from "@better-judge/contract";

import type { ConfirmedGroup } from "./confirmed-homework.ts";
import type { SessionGroup } from "./load-session-group.ts";
import type { AdapterLogger } from "./page-diagnostic.ts";

import { assignmentIndex } from "./assignment-numbers.ts";
import { hseDeadlineHeaderLabel } from "./deadline-label.ts";
import { deadlinePublication } from "./deadline-publication.ts";
import { groupStandings } from "./standings.ts";

function variantIds(
  numbers: readonly string[],
  problems: readonly ProblemSummary[],
): null | readonly ProblemId[] {
  const index = assignmentIndex(problems);
  const ids = numbers.flatMap((number) => {
    const problem = index.get(number);
    return problem === undefined || problem === "ambiguous" ? [] : problem.id;
  });
  return new Set(ids).size === numbers.length ? ids : null;
}

async function statusProblems(
  session: ContestSession,
  signal?: AbortSignal,
): Promise<readonly ProblemSummary[]> {
  const { problems } = await session.status({ signal });
  return problems;
}

type HomeworkSource = {
  readonly session: ContestSession;
  readonly loadGroup: () => SessionGroup | undefined;
  readonly logger: AdapterLogger;
  readonly subscribe: (listener: () => void) => () => void;
};

const standingsFeature = ({ session, loadGroup }: HomeworkSource): StandingsFeature => {
  const publishedRows = async (signal?: AbortSignal) => {
    const state = await loadGroup()?.read(signal);
    const rows =
      state?.value?.homeworks.find(({ contestId }) => contestId === session.ref.contestId)
        ?.publishedRows ?? [];
    if (
      state?.error !== undefined &&
      (state.publishedVersion !== state.version || rows.length === 0)
    ) {
      throw state.error;
    }
    return rows;
  };
  return {
    isAvailable: async (signal) => {
      const rows = await publishedRows(signal);
      return rows.length > 0;
    },
    load: async (signal, knownProblems) => {
      const rows = await publishedRows(signal);
      const problems =
        knownProblems ?? (rows.length === 0 ? [] : await statusProblems(session, signal));
      return groupStandings(rows, problems);
    },
  };
};

/** Keeps the problem of the judge's deadline, but not its block: HSE accepts late submissions. */
const deadline = ({ at, problemId }: Pick<DeadlineNote, "at" | "problemId">): DeadlineNote => ({
  ...(problemId !== undefined && { problemId }),
  at,
  title: "Дедлайн",
  formatDate: (style) => formatMoscowDeadline(at, style),
  formatHeaderLabel: (nowMs) => hseDeadlineHeaderLabel(at, nowMs),
});

const publishedDeadline = (
  entry: ConfirmedGroup["homeworks"][number] | undefined,
  state: ReturnType<SessionGroup["snapshot"]> | undefined,
): readonly DeadlineNote[] => {
  const at = entry?.deadlineAt ?? null;
  const confirmedAt = entry?.deadlineConfirmedAt;
  const isStale = state?.version !== state?.publishedVersion || entry?.deadlineStale === true;
  return at === null || confirmedAt === undefined
    ? []
    : [{ ...deadline({ at }), publication: { confirmedAt, stale: isStale } }];
};

const publication = ({
  session,
  loadGroup,
  subscribe,
}: HomeworkSource): NonNullable<ContestSession["publication"]> => ({
  subscribe,
  snapshot: () => {
    const state = loadGroup()?.snapshot();
    if (state === undefined) {
      return;
    }
    const { version, publishedVersion } = state;
    const entry = state.value?.homeworks.find((item) => item.contestId === session.ref.contestId);
    const currentDeadline = deadlinePublication(state, entry);
    const confirmedAt = entry?.variantConfirmedAt;
    const isStale = version !== publishedVersion || entry?.variantStale === true;
    return {
      version,
      publishedVersion,
      ...(version !== publishedVersion && { standingsFailure: { error: state.error } }),
      ...(currentDeadline !== undefined && { deadline: currentDeadline }),
      ...(confirmedAt !== undefined && { variant: { confirmedAt, stale: isStale } }),
    };
  },
  retry: async () => {
    await loadGroup()?.read(undefined, true);
  },
  selectDeadlines: (loaded) => {
    if (loaded.some((note) => note.publication === undefined)) {
      return loaded;
    }
    const state = loadGroup()?.snapshot();
    const entry = state?.value?.homeworks.find((item) => item.contestId === session.ref.contestId);
    return publishedDeadline(entry, state);
  },
});

export function decorateHomework(
  source: HomeworkSource,
): Required<Pick<ContestSession, "deadlines" | "publication" | "standings" | "variant">> {
  const { session, loadGroup, logger } = source;
  const homework = async (signal?: AbortSignal) => {
    const state = await loadGroup()?.read(signal);
    const group = state?.value ?? null;
    const entry = group?.homeworks.find(({ contestId }) => contestId === session.ref.contestId);
    if (entry === undefined && group !== null) {
      logger.warn("Unable to read the HSE homework for this contest.");
    }
    return entry;
  };

  return {
    standings: standingsFeature(source),
    publication: publication(source),
    variant: {
      load: async (signal, knownProblems) => {
        const [entry, problems] = await Promise.all([
          homework(signal),
          knownProblems ?? statusProblems(session, signal),
        ]);
        const numbers = entry?.problemNumbers ?? null;
        if (numbers !== null && problems.length > 0) {
          const ids = variantIds(numbers, problems);
          if (ids !== null) {
            return ids;
          }
          logger.warn("Unable to match the HSE variant to eJudge problems.");
        }
        return problems.map(({ id }) => id);
      },
    },
    deadlines: {
      load: async (signal) => {
        const [entry, native] = await Promise.all([
          homework(signal),
          session.deadlines?.load(signal) ?? [],
        ]);
        return native.length > 0
          ? native.map((note) => deadline(note))
          : publishedDeadline(entry, loadGroup()?.snapshot());
      },
    },
  };
}
