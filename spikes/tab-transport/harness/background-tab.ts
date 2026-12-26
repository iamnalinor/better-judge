import { performance } from "node:perf_hooks";
import { setTimeout as delay } from "node:timers/promises";

import { CONTEST, participant } from "./judge.ts";

const MINUTES = 7;

/** Browsers slow hidden tabs down more after five minutes. */
export const checkBackgroundTab: SpikeScenario = async ({ browser, url }) => {
  await browser.open(url);
  await browser.click();
  await browser.app("signIn", participant.login, participant.password, CONTEST);
  const requests = [];
  for (let minute = 0; minute <= MINUTES; minute += 1) {
    const start = performance.now();
    const reply = (await browser.app("call", "contest-status-json")) as SpikeOutcome;
    const ms = Math.round(performance.now() - start);
    const visibility = reply.type === "reply" ? reply.visibility : "unknown";
    requests.push({ minute, outcome: reply.type, visibility, ms });
    if (minute < MINUTES) {
      await delay(60_000);
    }
  }
  return requests;
};
