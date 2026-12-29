import {
  type ContestSession,
  extendSession,
  type ProblemId,
  type ProblemSummary,
  type SiteAdapter,
  type StandingsFeature,
  type VariantFeature,
} from "@better-judge/contract";

/** "A (start)" and "3. Sum" begin with the usual name, "Task 3" ends with it. */
const USUAL_NAMES = [/^(\p{L}|\d{1,2})(?:[.:_(-]|\s+[(–—-])\D*$/u, /^\D*[\s_:/#](\d{1,2})$/u];

/** Names of up to three characters fit everywhere. */
const LONG_NAME = 4;

const usualName = (name: string): string => {
  const patterns = name.length < LONG_NAME ? [] : USUAL_NAMES;
  return patterns.map((pattern) => pattern.exec(name)?.[1]).find(Boolean) ?? name;
};

type Names = ReadonlyMap<ProblemId, { readonly judge: string; readonly shown: string }>;

/** Problems that would share a letter or a number keep the judge's names. */
const chooseNames = (problems: readonly ProblemSummary[]): Names => {
  const usual = problems.map(({ shortName }) => usualName(shortName));
  const counts = Map.groupBy(usual, (name) => name.toUpperCase());
  return new Map(
    problems.map(({ id, shortName }, index) => {
      const name = usual[index] ?? shortName;
      const isUnique = counts.get(name.toUpperCase())?.length === 1;
      return [id, { judge: shortName, shown: isUnique ? name : shortName }];
    }),
  );
};

/** A problem without a title keeps its full name as one. */
const rename = <T extends ProblemSummary>(problem: T, names: Names): T => {
  const name = names.get(problem.id);
  return name?.judge === problem.shortName && name.shown !== name.judge
    ? { ...problem, shortName: name.shown, title: problem.title ?? name.judge }
    : problem;
};

const defineCachedFeature = <Key extends "standings" | "variant">({
  key,
  read,
  target,
  wrap,
}: {
  readonly key: Key;
  readonly read: () => ContestSession[Key];
  readonly target: ContestSession;
  readonly wrap: (feature: NonNullable<ContestSession[Key]>) => NonNullable<ContestSession[Key]>;
}): void => {
  let cached:
    | undefined
    | {
        readonly source: NonNullable<ContestSession[Key]>;
        readonly shown: NonNullable<ContestSession[Key]>;
      };
  Object.defineProperty(target, key, {
    configurable: true,
    enumerable: true,
    get: () => {
      const feature = read();
      if (feature === undefined) {
        return;
      }
      if (feature !== cached?.source) {
        cached = { source: feature, shown: wrap(feature) };
      }
      return cached.shown;
    },
  });
};

const decorate = (session: ContestSession): ContestSession => {
  // One problem does not show whether another shares its letter, so the names wait for a status.
  let names: Names = new Map();
  /** The judge's table and variant are matched by the judge's names. */
  const judgeName = (problem: ProblemSummary): ProblemSummary => {
    const name = names.get(problem.id);
    return name?.shown === problem.shortName ? { ...problem, shortName: name.judge } : problem;
  };
  const renameTable = (standings: StandingsFeature): StandingsFeature => ({
    ...standings,
    load: async (signal, knownProblems) => {
      const { problems, ...rest } = await standings.load(
        signal,
        knownProblems?.map((problem) => judgeName(problem)),
      );
      return { ...rest, problems: problems.map((problem) => rename(problem, names)) };
    },
  });
  const renameVariant = (variant: VariantFeature): VariantFeature => ({
    ...variant,
    load: async (signal, knownProblems) =>
      await variant.load(
        signal,
        knownProblems?.map((problem) => judgeName(problem)),
      ),
  });
  const extended = extendSession(session, {
    status: async (request) => {
      const status = await session.status(request);
      names = chooseNames(status.problems);
      return { ...status, problems: status.problems.map((problem) => rename(problem, names)) };
    },
    problem: async (id, signal) => rename(await session.problem(id, signal), names),
  });
  // The judge can publish the table or variant after the session has opened.
  defineCachedFeature({
    key: "standings",
    read: () => session.standings,
    target: extended,
    wrap: renameTable,
  });
  defineCachedFeature({
    key: "variant",
    read: () => session.variant,
    target: extended,
    wrap: renameVariant,
  });
  return extended;
};

/** Shows "A" instead of "A (start)" on every judge where that is enough to tell problems apart. */
export const shortNamesAdapter: SiteAdapter = {
  id: "short-names",
  matches: () => true,
  decorate,
};
