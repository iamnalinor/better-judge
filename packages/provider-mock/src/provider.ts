import type {
  ContestProvider,
  ContestSummary,
  Credentials,
  InstanceRef,
} from "@better-judge/contract";

import type { Tweaks, TweaksStore } from "./tweaks.ts";

import { checkAbort, type MockClock, systemClock, wait } from "./clock.ts";
import { closingTime } from "./deadlines.ts";
import { failure } from "./failure.ts";
import { createRunHistory, type RunHistory } from "./runs.ts";
import { createSession } from "./session.ts";
import { createMockWorld, type MockContest, type MockWorld } from "./world.ts";

type MockProviderOptions = {
  readonly tweaks: TweaksStore;
  readonly world?: MockWorld;
  readonly clock?: MockClock;
};

const checkLogin = (credentials: Credentials, outcome: Tweaks["loginOutcome"]): void => {
  if (outcome === "net") {
    throw failure("timeout", "LOGIN_RESPONSE_TIMED_OUT");
  }
  if (outcome === "captcha") {
    throw failure("forbidden", "CAPTCHA_REQUIRED");
  }
  if (outcome === "wrong" || credentials.login.trim() === "" || credentials.password === "") {
    throw failure("invalidCredentials", "INVALID_LOGIN_OR_PASSWORD");
  }
};

const findContest = (world: MockWorld, id: string): MockContest => {
  const contest = world.contests.find((item) => item.id === id);
  if (contest === undefined) {
    throw failure("notFound", "CONTEST_NOT_FOUND");
  }
  return contest;
};

const createTimeline = (clock: MockClock, world: MockWorld, tweaks: TweaksStore) => {
  const origin = clock.now();
  const offset = origin - world.referenceTime;
  let scenario = tweaks.get().deadline;
  let scenarioStartedAt = origin;
  const observe = ({ deadline }: Tweaks): void => {
    if (deadline === scenario) {
      return;
    }

    scenario = deadline;
    scenarioStartedAt = clock.now();
  };
  return {
    origin,
    offset,
    observe,
    endsAt: (contest: MockContest, settings: Tweaks): number => {
      observe(settings);
      return closingTime(contest, { offset, scenarioStartedAt }, scenario);
    },
  };
};

const createHistories = (offset: number, tweaks: TweaksStore) => {
  const entries = new Map<string, RunHistory>();
  let revision = tweaks.getHistoryRevision();
  const observe = (): void => {
    const updated = tweaks.getHistoryRevision();
    if (updated === revision) {
      return;
    }
    entries.clear();
    revision = updated;
  };
  return {
    observe,
    for: (key: string, contest: MockContest): RunHistory => {
      observe();
      const current =
        entries.get(key) ?? createRunHistory(contest, offset, tweaks.get().history === "seed");
      entries.set(key, current);
      return current;
    },
  };
};

const prepareRequest = async (
  options: { readonly clock: MockClock; readonly tweaks: TweaksStore },
  signal?: AbortSignal,
): Promise<Tweaks> => {
  const { clock, tweaks } = options;
  await wait(clock, tweaks.get().latencyMs, signal);
  checkAbort(signal);
  const settings = tweaks.get();
  if (settings.offline) {
    throw failure("offline", "NETWORK_UNAVAILABLE");
  }
  return settings;
};

const publicMethods = (
  world: MockWorld,
  timeline: ReturnType<typeof createTimeline>,
  request: (signal?: AbortSignal) => Promise<Tweaks>,
): Omit<ContestProvider, "login"> => {
  const summarize = (
    contest: MockContest,
    instance: InstanceRef,
    settings: Tweaks,
  ): ContestSummary => ({
    ref: { instance, contestId: contest.id },
    title: contest.title,
    endsAt: timeline.endsAt(contest, settings),
  });
  return {
    kind: "mock",
    probe: async (instance, signal) => {
      await request(signal);
      checkAbort(signal);
      return { instance, title: "Better Judge" };
    },
    catalog: async (instance, signal) => {
      const settings = await request(signal);
      checkAbort(signal);
      if (!settings.features.catalog) {
        return;
      }
      return {
        load: async (loadSignal) => {
          const loaded = await request(loadSignal);
          checkAbort(loadSignal);
          return world.contests.map((contest) => summarize(contest, instance, loaded));
        },
      };
    },
    contestInfo: async (ref, signal) => {
      const settings = await request(signal);
      checkAbort(signal);
      return summarize(findContest(world, ref.contestId), ref.instance, settings);
    },
  };
};

export const createMockProvider = ({
  tweaks,
  world = createMockWorld(),
  clock = systemClock,
}: MockProviderOptions): ContestProvider => {
  const timeline = createTimeline(clock, world, tweaks);
  const histories = createHistories(timeline.offset, tweaks);
  const request = async (signal?: AbortSignal): Promise<Tweaks> =>
    await prepareRequest({ clock, tweaks }, signal);
  return {
    ...publicMethods(world, timeline, request),
    login: async (ref, credentials, signal) => {
      const settings = await request(signal);
      checkAbort(signal);
      checkLogin(credentials, settings.loginOutcome);
      const contest = findContest(world, ref.contestId);
      if (contest.unavailable === true) {
        throw failure("protocol", "CONTEST_TASKS_UNAVAILABLE");
      }
      const login = credentials.login.trim();
      const key = JSON.stringify([ref.instance.origin, ref.instance.entryPath, contest.id, login]);
      return createSession({
        ref,
        contest,
        clock,
        tweaks,
        origin: timeline.origin,
        languages: world.languages,
        user: { id: login, login, displayName: world.displayName },
        endsAt: (state) => timeline.endsAt(contest, state),
        history: () => histories.for(key, contest),
        observeTweaks: (state) => {
          timeline.observe(state);
          histories.observe();
        },
      });
    },
  };
};
