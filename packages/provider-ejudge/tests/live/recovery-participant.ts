import {
  type ContestSession,
  languageId,
  problemId,
  type RunId,
  type SubmitInput,
  type Transport,
} from "@better-judge/contract";

// eslint-disable-next-line import-x/no-relative-packages -- The Docker seed owns the live stand manifest.
import manifest from "../../../../docker/ejudge/seed/manifest.json";
import { createEjudgeProvider } from "../../src/index.ts";
import { lostConnectionProxy } from "./lost-connection.ts";

/** A unique Python solution of the first or the given problem. */
export const solution = (problem = "1"): SubmitInput => {
  const python = manifest.languages.find((language) => language.shortName === "python3");
  if (python === undefined) {
    throw new Error("Missing Python seed");
  }
  return {
    problemId: problemId(problem),
    languageId: languageId(python.id),
    source: `print(sum(map(int, input().split())))  # проверка ${crypto.randomUUID()}\r\n`,
  };
};

const transport: Transport = {
  kind: "fetch",
  send: async (req, signal) => {
    const response = await fetch(req.url, {
      method: req.method,
      ...(req.body !== undefined && { body: req.body }),
      signal: signal ?? AbortSignal.timeout(10_000),
      redirect: "manual",
    });
    return {
      status: response.status,
      url: req.url,
      headers: response.headers,
      text: async () => await response.text(),
      bytes: async () => new Uint8Array(await response.arrayBuffer()),
    };
  },
};

type Participant = {
  readonly proxy: Awaited<ReturnType<typeof lostConnectionProxy>>;
  readonly session: ContestSession;
  /** Actions sent since the login. */
  readonly actions: readonly string[];
  /** Runs on the first or the given problem, newest first. */
  readonly ids: (problem?: string) => Promise<readonly RunId[]>;
  readonly close: () => Promise<void>;
};

const seededUser = (login: string) => {
  const user = manifest.users.find((item) => item.login === login);
  if (user === undefined) {
    throw new Error("Missing participant seed");
  }
  return user;
};

const loopbackPort = (base: string): number => {
  const { hostname, port } = new URL(base);
  if (hostname !== "127.0.0.1") {
    throw new Error("Live tests require a loopback stand");
  }
  return Number(port);
};

/** Signs in through a proxy of its own that can lose submission receipts. */
export async function participant(
  base: string,
  { contestId, login = "bj-bob" }: { readonly contestId: string; readonly login?: string },
): Promise<Participant> {
  const credentials = seededUser(login);
  const proxy = await lostConnectionProxy(loopbackPort(base));
  const instance = { origin: proxy.origin, entryPath: "/cgi-bin/new-client" };
  const actions: string[] = [];
  const recording: Transport = {
    ...transport,
    send: async (req, signal) => {
      const action = req.body?.get("action");
      actions.push(typeof action === "string" ? action : "");
      return await transport.send(req, signal);
    },
  };
  let session: ContestSession;
  try {
    session = await createEjudgeProvider({ transport: recording }).login(
      { instance, contestId },
      credentials,
    );
  } catch (error) {
    proxy.close();
    throw error;
  }
  actions.length = 0;
  return {
    proxy,
    session,
    actions,
    ids: async (problem = "1") => {
      const runs = await session.runs({ problemId: problemId(problem) });
      return runs.map((run) => run.id);
    },
    close: async () => {
      try {
        await session.logout();
      } finally {
        proxy.close();
      }
    },
  };
}
