import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

import { CONTEST, participant, readResult, submission } from "./judge.ts";

const readLog = "return document.getElementById('spike-log').value;";

type Seen = {
  /** The log before the page sends its own request. */
  readonly early: string;
  readonly log: string;
  readonly marker: string;
  readonly answer: SpikeOutcome;
  readonly session: readonly string[];
};

/** Only flags leave this function: the log itself may hold the password and the session. */
const judgeLog: (seen: Seen) => unknown = ({ early, log, marker, answer, session }) => {
  const isReply = answer.type === "reply";
  const encoded = isReply ? answer.base64.slice(0, 40) : marker;
  const findSecrets: (lines: readonly string[]) => Record<string, boolean> = (lines) => {
    const text = lines.join("\n");
    return {
      ownRequest: text.includes("canary"),
      password: text.includes(participant.password),
      session: session.some((value) => text.includes(value)),
      source: text.includes(marker) || text.includes(encoded),
    };
  };
  const lines = log.split("\n");
  return {
    pageScript: findSecrets(lines.filter((line) => !line.startsWith("worker saw"))),
    pageWorker: findSecrets(lines.filter((line) => line.startsWith("worker saw"))),
    relaySeesWorker: isReply && answer.hasWorker,
    // The page can count these requests, but their addresses carry no parameters.
    relayTimings: early
      .split("\n")
      .filter((line) => /^timing: (?:fetch|xmlhttprequest)/u.test(line))
      .map((line) => line.replaceAll(/\?\S*/gu, "?…")),
    extensionApiInPage: lines.filter((line) => line.startsWith("extension API")),
    newGlobalsInPage: lines.filter((line) => line.startsWith("new globals")),
  };
};

/** Leaves a worker of the page in control, then clicks the icon. */
const openHostilePage: (context: SpikeContext) => Promise<void> = async ({
  browser,
  front,
  url,
}) => {
  front.setPlan({ isHostile: true });
  await browser.open(url);
  await delay(1000);
  // Now the worker controls the page from its first request. A reload could go past it in Firefox.
  await browser.open(`${url}&again=1`);
  await browser.click();
};

export const checkIsolation: SpikeScenario = async (context) => {
  const { browser } = context;
  await openHostilePage(context);
  await browser.app("signIn", participant.login, participant.password, CONTEST);
  const marker = randomUUID();
  const { run_id: runId } = readResult(await browser.app("call", "submit-run", submission(marker)));
  const run: SpikeField[] = [["run_id", String(runId)]];
  const answer = (await browser.app("call", "download-run", run)) as SpikeOutcome;
  const early = String(await browser.page(readLog));
  await browser.page("document.getElementById('spike-log').click();");
  await delay(1000);
  const log = String(await browser.page(readLog));
  const session = (await browser.app("secrets")) as string[];
  return judgeLog({ early, log, marker, answer, session });
};
