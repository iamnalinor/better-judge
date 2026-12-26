import { Buffer } from "node:buffer";

import manifest from "../../../docker/ejudge/seed/manifest.json" with { type: "json" };

/** The test-only participant of the local stand. */
const user = manifest.users.find(({ login }) => login === "bj-alice");
if (user === undefined) {
  throw new Error("The stand has no bj-alice");
}
export const participant = user;
export const CONTEST = "1";
export const PYTHON = "23";

export const solution: (marker: string) => string = (marker) =>
  `# ${marker} проверка\na, b = map(int, input().split())\nprint(a + b)\n`;

export const submission: (marker: string) => SpikeField[] = (marker) => [
  ["prob_id", "1"],
  ["lang_id", PYTHON],
  ["file", { filename: "solution.py", base64: Buffer.from(solution(marker)).toString("base64") }],
];

/** Decodes the `result` of an eJudge reply that came through the tab. */
export const readResult: (outcome: unknown) => Record<string, unknown> = (outcome) => {
  const reply = outcome as SpikeOutcome;
  if (reply.type !== "reply") {
    throw new Error(`No reply: ${reply.type} ${reply.message}`);
  }
  const { result, error } = JSON.parse(Buffer.from(reply.base64, "base64").toString()) as {
    result?: Record<string, unknown>;
    error?: { symbol?: string };
  };
  return result ?? { error: error?.symbol };
};

/** Signs in to the judge past the browser and returns a function that calls its actions. */
export const signInDirectly: (
  judge: string,
) => Promise<(action: string, fields?: Record<string, string>) => Promise<Buffer>> = async (
  judge,
) => {
  let session: Record<string, string> = {};
  const call: (action: string, fields?: Record<string, string>) => Promise<Buffer> = async (
    action,
    fields = {},
  ) => {
    const response = await fetch(`${judge}/cgi-bin/new-client`, {
      method: "POST",
      body: new URLSearchParams({ action, json: "1", ...session, ...fields }),
      signal: AbortSignal.timeout(10_000),
    });
    return Buffer.from(await response.arrayBuffer());
  };
  const { login, password } = participant;
  const reply = await call("login-json", { login, password, contest_id: CONTEST });
  const { result } = JSON.parse(reply.toString()) as { result: { SID: string; EJSID: string } };
  session = { SID: result.SID, EJSID: result.EJSID };
  return call;
};

/** Counts the runs with this marker in the source. Other checks may submit at the same time. */
export const countRuns: (judge: string, marker: string) => Promise<number> = async (
  judge,
  marker,
) => {
  const call = await signInDirectly(judge);
  const list = await call("list-runs-json", { prob_id: "1" });
  const { result } = JSON.parse(list.toString()) as {
    result: { runs: { run_id: number }[] };
  };
  const recent = result.runs.map(({ run_id: id }) => id).toSorted((a, b) => b - a);
  let count = 0;
  for (const id of recent.slice(0, 40)) {
    const source = await call("download-run", { run_id: String(id) });
    count += source.includes(marker) ? 1 : 0;
  }
  await call("logout");
  return count;
};
