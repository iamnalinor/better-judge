import {
  type ContestSession,
  isProviderError,
  type Standings,
  type Transport,
} from "@better-judge/contract";

// eslint-disable-next-line import-x/no-relative-packages -- The Docker seed owns the live stand manifest.
import manifest from "../../../../docker/ejudge/seed/manifest.json";
import { createEjudgeProvider } from "../../src/index.ts";

const transport: Transport = {
  kind: "fetch",
  async send(req, signal) {
    const response = await fetch(req.url, {
      method: req.method,
      ...(req.headers !== undefined && { headers: req.headers }),
      ...(req.body !== undefined && { body: req.body }),
      signal: signal ?? AbortSignal.timeout(10_000),
      redirect: "manual",
      credentials: "omit",
    });
    return {
      status: response.status,
      headers: response.headers,
      url: req.url,
      text: async () => await response.text(),
      bytes: async () => new Uint8Array(await response.arrayBuffer()),
    };
  },
};

async function smoke(): Promise<void> {
  const instance = { origin: location.origin, entryPath: "/cgi-bin/new-client" };
  const full = manifest.contests[0];
  const alice = manifest.users.find((user) => user.login === "bj-alice");
  if (full === undefined || alice === undefined) {
    throw new Error("Missing browser test seed");
  }
  const provider = createEjudgeProvider({ transport });
  const session = await provider.login({ instance, contestId: full.id }, alice);
  try {
    await checkLegacyFeatures(session, alice.login);
  } finally {
    await session.logout();
  }
}

function checkStandings(standings: Standings, login: string): void {
  const self = standings.rows.find((row) => row.isCurrentUser);
  const a = standings.problems.find((problem) => problem.shortName === "A");
  if (
    a === undefined ||
    self?.displayName !== login ||
    self.cells.find((cell) => cell.problemId === a.id)?.verdict?.kind !== "OK"
  ) {
    throw new Error("Missing seeded standings result");
  }
}

async function checkLegacyFeatures(session: ContestSession, login: string): Promise<void> {
  if (session.standings === undefined || session.clars === undefined) {
    throw new Error("Missing legacy session features");
  }
  checkStandings(await session.standings.load(), login);
  const { messages } = await session.clars.list();
  const [clar] = messages;
  if (clar === undefined) {
    throw new Error("Missing seeded clarification");
  }
  const message = await session.clars.read(clar.id);
  if (message.id !== clar.id || message.subject !== clar.subject) {
    throw new Error("Unexpected clarification");
  }
}

async function report(message: string): Promise<void> {
  await fetch("/result", { method: "POST", body: message });
}

try {
  await smoke();
  await report("pass");
} catch (error) {
  await report(isProviderError(error) ? error.kind : "smoke failed");
}
