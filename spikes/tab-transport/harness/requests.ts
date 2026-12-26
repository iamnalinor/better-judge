import { Buffer } from "node:buffer";
import { randomUUID } from "node:crypto";

import { waitFor } from "./desktop.ts";
import { CONTEST, participant, readResult, signInDirectly, submission } from "./judge.ts";

const UNFINISHED = 95;

/** The participant signs in on the judge's own page, which gives the tab an EJSID cookie. */
const signInOnPage: (browser: SpikeBrowser) => Promise<void> = async (browser) => {
  await browser.page(
    `document.querySelector("[name=login]").value = ${JSON.stringify(participant.login)};
     document.querySelector("[name=password]").value = ${JSON.stringify(participant.password)};
     setTimeout(() => document.querySelector("[name=action_2]").click(), 0);`,
  );
  await waitFor(async () => {
    try {
      const signedIn = await browser.page(
        "return document.readyState === 'complete' && document.querySelector('[name=password]') === null;",
      );
      return signedIn === true ? true : undefined;
    } catch {
      // The page is being replaced.
      return;
    }
  }, "the page after sign-in");
};

const bytes: (outcome: unknown) => Buffer = (outcome) => {
  const reply = outcome as SpikeOutcome;
  return Buffer.from(reply.type === "reply" ? reply.base64 : "", "base64");
};

const waitForVerdict: (browser: SpikeBrowser, runId: string) => Promise<unknown> = async (
  browser,
  runId,
) =>
  await waitFor(async () => {
    const { run } = readResult(await browser.app("call", "run-status-json", [["run_id", runId]]));
    const { status } = run as { status: number };
    return status < UNFINISHED ? status : undefined;
  }, "the verdict");

const sendEverything: (context: SpikeContext) => Promise<Record<string, unknown>> = async ({
  browser,
  judge,
}) => {
  const direct = await signInDirectly(judge);
  const { login, password } = participant;
  const signIn = await browser.app("signIn", login, password, CONTEST);
  const status = readResult(await browser.app("call", "contest-status-json"));
  const file: SpikeField[] = [
    ["prob_id", "4"],
    ["file", "diagram.png"],
  ];
  const picture = bytes(await browser.app("call", "get-file", file));
  const marker = randomUUID();
  const { run_id: runId } = readResult(await browser.app("call", "submit-run", submission(marker)));
  const run = String(runId);
  const verdict = await waitForVerdict(browser, run);
  const test = { run_id: run, num: "1", index: "0" };
  const testInput = bytes(await browser.app("call", "run-test-json", Object.entries(test)));
  const source = await direct("download-run", { run_id: run });
  return {
    signIn,
    status: "contest" in status,
    getFile: {
      bytes: picture.length,
      isPng: picture.includes(Buffer.from([0x89, 0x50, 0x4e, 0x47])),
      isExact: picture.equals(await direct("get-file", { prob_id: "4", file: "diagram.png" })),
    },
    submit: { verdict, isSourceExact: source.toString().includes(submissionText(marker)) },
    runTest: {
      bytes: testInput.length,
      isExact: testInput.equals(await direct("run-test-json", test)),
    },
  };
};

const submissionText: (marker: string) => string = (marker) => {
  const [, file] = (submission(marker) as [SpikeField, SpikeField, SpikeField])[2];
  return typeof file === "string" ? file : Buffer.from(file.base64, "base64").toString();
};

const measureHeaders: (context: SpikeContext, options: object) => Promise<unknown> = async (
  { browser, front },
  options,
) => {
  front.take();
  await browser.app("call", "contest-status-json", [], options);
  const [{ headers, referer, cookies } = {} as Partial<SpikeArrival>] = front.take();
  return { headers, referer, cookies };
};

/** Another policy for the page, then a new click, because the page is new. */
const measurePolicy: (context: SpikeContext, csp: string) => Promise<unknown> = async (
  { browser, front },
  csp,
) => {
  front.setPlan({ csp });
  await browser.reload();
  await browser.click();
  front.setPlan({});
  const pageFetch = await browser.page(
    `try { await fetch(location.pathname); return "allowed"; } catch { return "blocked"; }`,
  );
  const measure: (options: object) => Promise<unknown> = async (options) => {
    front.take();
    const contest: SpikeField[] = [["contest_id", CONTEST]];
    const outcome = (await browser.app(
      "call",
      "contest-info-json",
      contest,
      options,
    )) as SpikeOutcome;
    const [arrival] = front.take();
    return {
      outcome: outcome.type,
      isArrived: arrival !== undefined,
      origin: arrival?.headers["origin"],
    };
  };
  return { pageFetch, fetch: await measure({}), xhr: await measure({ isXhr: true }) };
};

export const checkRequests: SpikeScenario = async (context) => {
  const { browser, url } = context;
  await browser.open(url);
  await signInOnPage(browser);
  await browser.click();
  const { active } = (await browser.app("tab")) as { active?: boolean };
  const { visibility } = (await browser.app("call", "contest-status-json")) as {
    visibility?: string;
  };
  return {
    judgeTab: { active, visibility },
    requests: await sendEverything(context),
    omit: await measureHeaders(context, {}),
    include: await measureHeaders(context, { credentials: "include" }),
    pastTab: await measureHeaders(context, { isPastTab: true }),
    policyWithoutConnections: await measurePolicy(context, "default-src 'none'"),
    policyWithOwnConnections: await measurePolicy(
      context,
      "default-src 'none'; connect-src 'self'",
    ),
    policyWithSandbox: await measurePolicy(context, "sandbox allow-scripts"),
  };
};
