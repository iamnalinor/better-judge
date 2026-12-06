import type {
  Clarification,
  ContestSession,
  CustomRunResult,
  ProblemId,
  SubmitInput,
} from "@better-judge/contract";

import type { RunHistory } from "./runs.ts";
import type { Tweaks } from "./tweaks.ts";
import type { MockContest } from "./world.ts";

import { deadlineNotes } from "./deadlines.ts";
import { failure } from "./failure.ts";
import { autoVerdict, judge } from "./judging.ts";
import { standingsFor } from "./standings.ts";

type OptionalFeatures = Pick<
  ContestSession,
  "clars" | "customRun" | "deadlines" | "runTest" | "standings" | "variant"
>;
export type SessionFeatures = { -readonly [Key in keyof OptionalFeatures]: OptionalFeatures[Key] };
type CheckedCall = <T>(
  signal: AbortSignal | undefined,
  action: (tweaks: Tweaks) => T,
) => Promise<T>;

type FeatureContext = {
  readonly contest: MockContest;
  readonly displayName: string;
  readonly origin: number;
  readonly endsAt: (tweaks: Tweaks) => number;
  readonly history: () => RunHistory;
  readonly validateSubmission: (
    input: SubmitInput,
    tweaks: Tweaks,
  ) => MockContest["problems"][number];
};

const setFeature = <Key extends keyof SessionFeatures>(
  target: SessionFeatures,
  key: Key,
  feature: SessionFeatures[Key],
): void => {
  if (feature === undefined) {
    Reflect.deleteProperty(target, key);
  } else {
    Object.assign(target, { [key]: feature });
  }
};

const clarification = (origin: number): Clarification => ({
  id: "1",
  subject: "Примеры в условиях задач",
  sentAt: origin - 60_000,
  body: "Данные читайте со стандартного ввода, ответ выводите на стандартный вывод.",
});

const customRun = (
  call: CheckedCall,
  context: FeatureContext,
): NonNullable<SessionFeatures["customRun"]> => {
  const results = new Map<string, CustomRunResult>();
  return {
    submit: async (input, signal) =>
      await call(signal, (tweaks) => {
        const problem = context.validateSubmission(input, tweaks);
        const isDivision = context.contest.id === "2401" && problem.no === 13;
        const script = tweaks.verdictScript.verdict;
        const verdict = script === "auto" ? autoVerdict(input.source, isDivision) : script;
        const { compilerLog, memoryBytes, timeMs } = judge(problem, {
          verdict,
          source: input.source,
          isDivision,
        });
        const sample = problem.samples.find(
          ({ input: sampleInput }) => sampleInput === input.stdin.trim(),
        );
        const id = String(results.size + 1);
        results.set(id, {
          verdict,
          ...(compilerLog !== undefined && { compilerLog }),
          ...(timeMs !== undefined && { timeMs }),
          ...(memoryBytes !== undefined && { memoryBytes }),
          ...(verdict.kind === "OK" && { stdout: sample?.expected ?? input.stdin }),
        });
        return id;
      }),
    result: async (id, signal) =>
      await call(signal, () => {
        const result = results.get(id);
        if (result === undefined) {
          throw failure("notFound", "CUSTOM_RUN_NOT_FOUND");
        }
        return result;
      }),
  };
};

export const synchronizeFeatures = (
  target: SessionFeatures,
  context: FeatureContext & { readonly variant: readonly ProblemId[] },
  call: CheckedCall,
): ((tweaks: Tweaks) => void) => {
  const { contest, displayName, origin } = context;
  const clar = clarification(origin);
  const optional: Required<SessionFeatures> = {
    standings: {
      load: async (signal) =>
        await call(signal, (tweaks) =>
          standingsFor(
            contest,
            { displayName, runs: context.history().list(undefined, tweaks.scoring) },
            tweaks,
          ),
        ),
    },
    clars: {
      list: async (signal) =>
        await call(signal, () => [{ id: clar.id, subject: clar.subject, sentAt: clar.sentAt }]),
      read: async (id, signal) =>
        await call(signal, () => {
          if (id !== clar.id) {
            throw failure("notFound", "CLARIFICATION_NOT_FOUND");
          }
          return clar;
        }),
    },
    deadlines: {
      load: async (signal) =>
        await call(signal, (tweaks) => deadlineNotes(context.endsAt(tweaks), origin, contest)),
    },
    variant: { load: async (signal) => await call(signal, () => context.variant) },
    customRun: customRun(call, context),
    // eslint-disable-next-line max-params -- The positional arguments are part of the session contract.
    runTest: async (id, testNum, kind, range, signal) =>
      await call(signal, (tweaks) => context.history().bytes({ id, testNum, kind, range }, tweaks)),
  };
  return ({ features, protocolDepth }) => {
    setFeature(target, "standings", features.standings ? optional.standings : undefined);
    setFeature(target, "clars", features.clars ? optional.clars : undefined);
    setFeature(target, "deadlines", features.deadlines ? optional.deadlines : undefined);
    setFeature(target, "variant", features.variant ? optional.variant : undefined);
    setFeature(target, "customRun", features.customRun ? optional.customRun : undefined);
    setFeature(target, "runTest", protocolDepth === "testData" ? optional.runTest : undefined);
  };
};
