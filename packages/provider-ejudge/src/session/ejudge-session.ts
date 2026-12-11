import {
  type ContestRef,
  type ContestSession,
  type ProtocolDepth,
  providerError,
  type RunId,
  type Transport,
  type UserIdentity,
} from "@better-judge/contract";

import { checkStatus, client, jsonReply, type SessionPair } from "../client/ejudge-client.ts";
import { checkAborted } from "../client/retry-policy.ts";
import { entryUrl, malformed, numericId } from "../client/validation.ts";
import { decodeRun } from "../decode/run-details.ts";
import { decodeMessages } from "../decode/submission.ts";
import { resolveClars } from "../legacy/clars.ts";
import { type AvailabilityCache, resolveStandings } from "../legacy/standings.ts";
import { inlineEvidence, type Observe } from "../profile/instance-profile.ts";
import { decodeStatement } from "../statement/statement.ts";
import { compilerOptions } from "./compiler-options.ts";
import { contestData } from "./contest-data.ts";
import { files } from "./files.ts";
import { submissions } from "./submissions.ts";

export type EjudgeSession = ContestSession & {
  readonly runMessages: (
    id: RunId,
    signal?: AbortSignal,
  ) => Promise<ReturnType<typeof decodeMessages>>;
};
type Context = {
  ref: ContestRef;
  user: UserIdentity;
  transport: Transport;
  observe: Observe;
  available: AvailabilityCache;
};
function credentials(initial: SessionPair) {
  let pair: SessionPair | undefined = initial;
  return {
    read: (): SessionPair => {
      if (pair === undefined) {
        throw providerError({ kind: "sessionExpired", retryable: false }, "session closed");
      }
      return pair;
    },
    clear: () => {
      pair = undefined;
    },
  };
}

function sessionReads(
  api: ReturnType<typeof client>,
  context: Context,
  auth: ReturnType<typeof credentials>,
) {
  let depth: ProtocolDepth = "verdict";
  const run: ContestSession["run"] = async (id, signal) => {
    const result = await api.json(
      {
        action: "run-status-json",
        params: { run_id: numericId(id, true), enable_content: "1", max_content_size: "4096" },
      },
      (r) => decodeRun(r.result),
      signal,
    );
    if (result.id !== id) {
      throw malformed();
    }
    if (depth === "verdict" || result.protocolDepth === "testData") {
      depth = result.protocolDepth;
    }
    const inline = inlineEvidence(result);
    if (inline !== "unknown") {
      context.observe("inlineTests", inline);
    }
    return result;
  };
  const statement: ContestSession["statement"] = async (id, signal) =>
    await api.read(
      { action: "problem-statement-json", params: { problem: numericId(id) } },
      async (res) => {
        const text = await res.text();
        if (text.trimStart().startsWith("{") && /"ok"\s*:/u.test(text)) {
          jsonReply(text, res.status, "problem-statement-json");
        }
        checkStatus(res.status);
        const pair = auth.read();
        const cleaned = text.replaceAll(pair.SID, "").replaceAll(pair.EJSID, "");
        const result = decodeStatement(
          cleaned,
          res.headers.get("content-type") ?? "",
          entryUrl(context.ref.instance),
        );
        if (result.format === "markdown") {
          context.observe("markdownStatements", "yes");
        }
        return result;
      },
      signal,
    );
  return { run, statement, depth: () => depth };
}

/** Resolves the legacy HTML features by probing both pages once for this participant. */
async function legacyFeatures(
  parts: {
    api: ReturnType<typeof client>;
    auth: ReturnType<typeof credentials>;
    contest: Awaited<ReturnType<typeof contestData>>;
    session: Context;
  },
  signal?: AbortSignal,
) {
  const { api, auth, contest: data, session: ctx } = parts;
  const [standings, clars] = await Promise.all([
    resolveStandings(
      {
        api,
        credentials: auth.read,
        ref: ctx.ref,
        userId: ctx.user.id,
        selfName: ctx.user.displayName,
        selfLogin: ctx.user.login,
        available: ctx.available,
        contest: data.standingsStatus,
        initialPhase: data.initialPhase,
      },
      signal,
    ),
    resolveClars(
      {
        api,
        credentials: auth.read,
        base: entryUrl(ctx.ref.instance),
        ...(data.startedAt !== undefined && { startedAt: data.startedAt }),
      },
      signal,
    ),
  ]);
  return { standings, clars };
}

export async function openSession(
  ctx: Context,
  pair: SessionPair,
  signal?: AbortSignal,
): Promise<EjudgeSession> {
  const auth = credentials(pair);
  const api = client({ ...ctx, instance: ctx.ref.instance }, auth.read);
  const logout: ContestSession["logout"] = async (s) => {
    const response = api.json({ action: "logout" }, () => undefined, s);
    auth.clear();
    await response;
  };
  try {
    const data = await contestData(api, ctx, signal);
    const reads = sessionReads(api, ctx, auth);
    const binary = files(api);
    const { standings, clars } = await legacyFeatures(
      { api, auth, contest: data, session: ctx },
      signal,
    );
    const session: EjudgeSession = {
      runMessages: async (id, s) =>
        await api.json(
          { action: "run-messages-json", params: { run_id: numericId(id, true) } },
          (r) => decodeMessages(r.result),
          s,
        ),
      ref: ctx.ref,
      logout,
      user: ctx.user,
      status: data.status,
      compilerOptions: compilerOptions(api, data.languages, auth.read),
      problem: data.problem,
      ...(standings !== undefined && { standings }),
      ...(clars !== undefined && { clars }),
      ...submissions(api),
      run: reads.run,
      statement: reads.statement,
      attachment: binary.attachment,
      get protocolDepth() {
        return reads.depth();
      },
    };
    Object.defineProperties(session, {
      customRun: { enumerable: true, get: () => data.customRun },
      deadlines: { enumerable: true, get: () => data.deadlines },
      runTest: {
        enumerable: true,
        get: () => (reads.depth() === "testData" ? binary.runTest : undefined),
      },
    });
    checkAborted(signal);
    return session;
  } catch (error) {
    await Promise.allSettled([logout()]);
    throw error;
  }
}
