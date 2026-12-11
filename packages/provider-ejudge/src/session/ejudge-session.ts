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
import { clarsFeature, hasClarsPage } from "../legacy/clars.ts";
import { type AvailabilityCache, hasStandingsPage, standingsFeature } from "../legacy/standings.ts";
import { inlineEvidence, type Observe } from "../profile/instance-profile.ts";
import { decodeStatement } from "../statement/statement.ts";
import { compilerOptions } from "./compiler-options.ts";
import { checkDiscoveryError, contestData } from "./contest-data.ts";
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

// A failed probe cannot establish absence. Let a direct read retry the page
// and surface its own HTTP or protocol error if it is still broken.
async function canAttemptRead(probe: Promise<boolean>): Promise<boolean> {
  try {
    return await probe;
  } catch (error) {
    checkDiscoveryError(error);
    return true;
  }
}

async function legacyFeatures(
  parts: {
    api: ReturnType<typeof client>;
    auth: ReturnType<typeof credentials>;
    data: Awaited<ReturnType<typeof contestData>>;
    ctx: Context;
  },
  signal?: AbortSignal,
) {
  const { api, auth, data, ctx } = parts;
  let hasStandings = false;
  let hasClars = false;
  const table = {
    api,
    credentials: auth.read,
    ref: ctx.ref,
    userId: ctx.user.id,
    selfName: ctx.user.displayName,
    selfLogin: ctx.user.login,
    available: ctx.available,
    contest: data.standingsStatus,
    onHidden: () => {
      hasStandings = false;
    },
  };
  const messages = {
    api,
    credentials: auth.read,
    base: entryUrl(ctx.ref.instance),
    startedAt: () => data.current().flags.startedAt,
    onHidden: () => {
      hasClars = false;
    },
  };
  const standings = standingsFeature(table);
  const clars = clarsFeature(messages);
  let probedPhase = data.current().status.phase;
  const refresh = async (s?: AbortSignal) => {
    const phase = data.current().status.phase;
    [hasStandings, hasClars] = await Promise.all([
      canAttemptRead(hasStandingsPage(table, phase, s)),
      canAttemptRead(hasClarsPage(messages, s)),
    ]);
    probedPhase = phase;
  };
  await refresh(signal);
  return {
    standings: () => (hasStandings ? standings : undefined),
    clars: () => (hasClars ? clars : undefined),
    status: async (s?: AbortSignal) => {
      const next = await data.status(s);
      if (next.phase !== probedPhase) {
        await refresh(s);
      }
      return next;
    },
  };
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
    const legacy = await legacyFeatures({ api, auth, data, ctx }, signal);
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
      status: legacy.status,
      compilerOptions: compilerOptions(api, data.languages, auth.read),
      problem: data.problem,
      ...submissions(api),
      run: reads.run,
      statement: reads.statement,
      attachment: binary.attachment,
      get protocolDepth() {
        return reads.depth();
      },
    };
    Object.defineProperties(session, {
      standings: { enumerable: true, get: legacy.standings },
      clars: { enumerable: true, get: legacy.clars },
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
