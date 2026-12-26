import { setTimeout as delay } from "node:timers/promises";

import { CONTEST, participant, submission } from "./judge.ts";

/** The kind of the outcome without the reply, which may hold data of the participant. */
const summarize: (outcome: unknown) => string = (outcome) => {
  const { type, ...rest } = outcome as SpikeOutcome;
  if (type === "reply") {
    return "reply";
  }
  const { sent, message } = rest as { sent?: boolean; message: string };
  return `${type}, sent: ${sent ?? "yes"}, ${message}`;
};

/** Asks through the tab and past it. */
const call: (browser: SpikeBrowser) => Promise<{ tab: string; pastTab: string }> = async (
  browser,
) => {
  const options = { timeoutMs: 2000 };
  return {
    tab: summarize(await browser.app("call", "contest-status-json", [], options)),
    pastTab: summarize(
      await browser.app("call", "contest-status-json", [], { ...options, isPastTab: true }),
    ),
  };
};

const tabState: (browser: SpikeBrowser) => Promise<unknown> = async (browser) => {
  const tab = (await browser.app("tab")) as SpikeTabState | string;
  return typeof tab === "string"
    ? tab
    : { status: tab.status, discarded: tab.discarded, frozen: tab.frozen, hasUrl: "url" in tab };
};

/** What the application sees after the tab has changed, and what helps. */
const measureChange: (
  context: SpikeContext,
  change: () => Promise<void>,
) => Promise<Record<string, unknown>> = async ({ browser }, change) => {
  await browser.app("takeEvents");
  await change();
  const events = (await browser.app("takeEvents")) as unknown[][];
  const afterChange = await call(browser);
  const tab = await tabState(browser);
  const inject = await browser.app("inject");
  const afterInject = await call(browser);
  return {
    events: [...new Set(events.map(([name]) => name))],
    afterChange,
    tab,
    inject,
    afterInject,
  };
};

const measureInterruption: (context: SpikeContext) => Promise<unknown> = async ({
  browser,
  front,
}) => {
  front.setPlan({ delay: { action: "contest-status-json", ms: 1500 } });
  await browser.app("start", "contest-status-json");
  await delay(300);
  await browser.reload();
  const outcome = summarize(await browser.app("finish"));
  front.setPlan({});
  return outcome;
};

const measureBackground: (context: SpikeContext) => Promise<unknown> = async ({ browser }) => {
  const before = await browser.app("boot");
  const rules = await browser.app("setRules", "tab");
  await browser.stopBackground();
  await delay(500);
  const afterStop = await call(browser);
  const isRestarted = (await browser.app("boot")) !== before;
  const result = {
    afterStop,
    isRestarted,
    afterRestart: await call(browser),
    inject: await browser.app("inject"),
    rules: [rules, await browser.app("rules")],
  };
  await browser.app("setRules", "none");
  return result;
};

/** Whether the rule for the tab outlives a reload together with the grant. */
const measureRules: (context: SpikeContext) => Promise<unknown> = async ({ browser, front }) => {
  const readConnection: () => Promise<unknown> = async () => {
    front.take();
    await browser.app("call", "contest-status-json");
    return front.take()[0]?.headers["connection"] ?? "no request";
  };
  await browser.app("setRules", "tab");
  const beforeReload = await readConnection();
  await browser.reload();
  await browser.app("inject");
  const afterReload = await readConnection();
  await browser.app("setRules", "none");
  return { beforeReload, afterReload };
};

/** Whether a submission that the application gave up on still goes out after the tab wakes up. */
const measureFreeze: (context: SpikeContext, isEager: boolean) => Promise<unknown> = async (
  { browser, front },
  isEager,
) => {
  const { setFrozen } = browser;
  if (setFrozen === undefined) {
    return "not supported";
  }
  front.take();
  await setFrozen(true);
  const outcome = summarize(
    await browser.app("call", "submit-run", submission("frozen"), { timeoutMs: 1500, isEager }),
  );
  const tab = await tabState(browser);
  const whileFrozen = await call(browser);
  await setFrozen(false);
  await delay(1500);
  const copies = front.take().filter(({ action }) => action === "submit-run").length;
  return { outcome, tab, whileFrozen, copiesAfterWake: copies, afterWake: await call(browser) };
};

const measureDiscard: (context: SpikeContext) => Promise<unknown> = async (context) => {
  const { browser } = context;
  const seen: { isSameId?: unknown } = {};
  const discarded = await measureChange(context, async () => {
    seen.isSameId = await browser.app("discard");
    await delay(500);
  });
  return { ...seen, discarded };
};

const measureClosing: (context: SpikeContext) => Promise<unknown> = async (context) => {
  const result = await measureChange(context, async () => {
    await context.browser.closeJudge();
    await delay(300);
  });
  return result;
};

export const checkLifetime: SpikeScenario = async (context) => {
  const { browser, url, otherUrl } = context;
  await browser.open(url);
  await browser.click();
  await browser.app("signIn", participant.login, participant.password, CONTEST);
  const change: (change: () => Promise<void>) => Promise<unknown> = async (work) => {
    const result = await measureChange(context, work);
    await browser.click();
    return { ...result, afterClick: await call(browser) };
  };
  return {
    before: await call(browser),
    reload: await change(browser.reload),
    samePage: await change(async () => {
      await browser.open(url.replace("contest_id=1", "contest_id=2"));
    }),
    historyBack: await change(browser.back),
    otherSite: await measureChange(context, async () => {
      await browser.open(otherUrl);
    }),
    backFromOtherSite: await change(async () => {
      await browser.open(url);
    }),
    reloadDuringRequest: await measureInterruption(context),
    background: await afterClick(browser, async () => await measureBackground(context)),
    connectionHeaderWithRules: await measureRules(context),
    freezeWithHandshake: await afterClick(browser, async () => await measureFreeze(context, false)),
    freezeWithoutHandshake: await measureFreeze(context, true),
    discard: await measureDiscard(context),
    showDiscarded: await change(async () => {
      await browser.showJudge();
      await delay(1500);
    }),
    close: await measureClosing(context),
  };
};

const afterClick: (browser: SpikeBrowser, work: () => Promise<unknown>) => Promise<unknown> =
  async (browser, work) => {
    await browser.click();
    return await work();
  };
