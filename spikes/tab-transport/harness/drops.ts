import { randomUUID } from "node:crypto";

import { CONTEST, countRuns, participant, submission } from "./judge.ts";

const TRIALS = 20;

type DropContext = SpikeContext & { isPastTab: boolean };

const tally: (values: readonly unknown[]) => Record<string, number> = (values) => {
  const counts: Record<string, number> = {};
  for (const value of values) {
    const key = String(value);
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
};

/** A read opens a connection, as in the application, then the server loses every reply. */
const loseOne: (
  context: DropContext,
  plan: SpikePlan,
) => Promise<{ copies: number; first?: SpikeArrival; outcome: string; marker: string }> = async (
  { browser, front, isPastTab },
  plan,
) => {
  const marker = randomUUID();
  front.setPlan({});
  await browser.app("call", "contest-status-json", [], { isPastTab });
  front.setPlan(plan);
  front.take();
  const reply = (await browser.app("call", "submit-run", submission(marker), {
    timeoutMs: 15_000,
    isPastTab,
  })) as SpikeOutcome;
  const arrivals = front.take().filter(({ action }) => action === "submit-run");
  const [first] = arrivals;
  return {
    copies: arrivals.length,
    ...(first !== undefined && { first }),
    outcome: reply.type === "reply" ? `HTTP ${reply.status}` : reply.type,
    marker,
  };
};

const measure: (
  context: DropContext,
  how: "fin" | "rst",
  hasInterimReply: boolean,
) => Promise<unknown> = async (context, how, hasInterimReply) => {
  const plan = {
    lose: { action: "submit-run", times: Infinity, how, isForwarded: false },
    hasInterimReply,
  };
  const trials = [];
  for (let trial = 0; trial < TRIALS; trial += 1) {
    trials.push(await loseOne(context, plan));
  }
  return {
    trials: trials.length,
    copies: tally(trials.map(({ copies }) => copies)),
    outcomes: tally(trials.map(({ outcome }) => outcome)),
    reusedConnection: tally(trials.map(({ first }) => (first?.requestOnSocket ?? 0) > 1)),
    connection: tally(trials.map(({ first }) => first?.headers["connection"])),
    expect: tally(trials.map(({ first }) => first?.headers["expect"])),
  };
};

/** The judge gets the submission, and only the first reply or every reply is lost. */
const measureJudge: (context: DropContext, times: number) => Promise<unknown> = async (
  context,
  times,
) => {
  const { browser, front, judge } = context;
  const { copies, outcome, marker } = await loseOne(context, {
    lose: { action: "submit-run", times, how: "fin", isForwarded: true },
  });
  front.setPlan({});
  const status = (await browser.app("call", "contest-status-json")) as SpikeOutcome;
  return { copies, outcome, runs: await countRuns(judge, marker), nextRequest: status.type };
};

export const checkDrops: (options: {
  rules: "none" | "page" | "tab";
  isPastTab?: boolean;
}) => SpikeScenario =
  ({ rules: target, isPastTab = false }) =>
  async (spike) => {
    const context = { ...spike, isPastTab };
    const { browser, url } = context;
    await browser.open(url);
    await browser.click();
    const rules = await browser.app("setRules", target);
    await browser.app("signIn", participant.login, participant.password, CONTEST);
    return {
      rules,
      "fin, interim reply": await measure(context, "fin", true),
      "rst, interim reply": await measure(context, "rst", true),
      "fin, no interim reply": await measure(context, "fin", false),
      "rst, no interim reply": await measure(context, "rst", false),
      judgeLosesFirstReply: await measureJudge(context, 1),
      judgeLosesEveryReply: await measureJudge(context, Infinity),
    };
  };
