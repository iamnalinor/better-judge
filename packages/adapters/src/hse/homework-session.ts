import type {
  ContestSession,
  ProblemId,
  ProblemSummary,
  StandingsFeature,
} from "@better-judge/contract";

import type { AdapterLogger, SessionGroup } from "./load-session-group.ts";

import { assignmentIndex } from "./assignment-numbers.ts";
import { hseDeadlineHeaderLabel } from "./deadline-label.ts";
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
};

const standingsFeature = ({ session, loadGroup }: HomeworkSource): StandingsFeature => {
  const publishedRows = async (signal?: AbortSignal) => {
    const group = (await loadGroup()?.loadPublished(signal)) ?? null;
    return (
      group?.homeworks.find(({ contestId }) => contestId === session.ref.contestId)
        ?.publishedRows ?? []
    );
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

export function decorateHomework(
  source: HomeworkSource,
): Required<Pick<ContestSession, "deadlines" | "standings" | "variant">> {
  const { session, loadGroup, logger } = source;
  const homework = async (signal?: AbortSignal) => {
    const group = (await loadGroup()?.load(signal)) ?? null;
    const entry = group?.homeworks.find(({ contestId }) => contestId === session.ref.contestId);
    if (entry === undefined && group !== null) {
      logger.warn("Unable to read the HSE homework for this contest.");
    }
    return entry;
  };

  return {
    standings: standingsFeature(source),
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
        // One contest-wide deadline from eJudge, falling back to the public schedule. Submissions stay open.
        const at = native[0]?.at ?? entry?.deadlineAt ?? null;
        return at === null
          ? []
          : [
              {
                at,
                title: "Дедлайн",
                formatHeaderLabel: (nowMs: number) => hseDeadlineHeaderLabel(at, nowMs),
              },
            ];
      },
    },
  };
}
