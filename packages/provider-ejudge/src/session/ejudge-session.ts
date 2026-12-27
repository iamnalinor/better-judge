import {
  type ContestRef,
  type ContestSession,
  type ProblemId,
  type ProtocolDepth,
  providerError,
  type RetryCatalogStatus,
  type RunId,
  type StatusRequest,
  type Transport,
  type UserIdentity,
} from "@better-judge/contract";

import { checkStatus, client, jsonReply, type SessionPair } from "../client/ejudge-client.ts";
import { checkAborted } from "../client/retry-policy.ts";
import { entryUrl, malformed, numericId } from "../client/validation.ts";
import { decodeRun } from "../decode/run-details.ts";
import { decodeMessages } from "../decode/submission.ts";
import { AVAILABILITY_TTL_MS, type AvailabilityCache, type Phase } from "../legacy/availability.ts";
import { clarsFeature, hasClarsPage } from "../legacy/clars.ts";
import { participantName } from "../legacy/participant-name.ts";
import { probeStandings, standingsFeature } from "../legacy/standings.ts";
import { inlineEvidence, type Observe } from "../profile/instance-profile.ts";
import { decodeStatement } from "../statement/statement.ts";
import { compilerOptions } from "./compiler-options.ts";
import { contestData } from "./contest-data.ts";
import { files } from "./files.ts";
import { pageDiscovery } from "./page-discovery.ts";
import { parseRunRequest, runSource } from "./run-source.ts";
import { submissions } from "./submissions.ts";

export type EjudgeSession = ContestSession & {
  /** Recheck deadlines and problem results immediately, even during a burst of status reads. */
  readonly refreshProblemCapabilities: ContestSession["status"];
  readonly runMessages: (
    id: RunId,
    signal?: AbortSignal,
  ) => Promise<ReturnType<typeof decodeMessages>>;
};
/** What the caller adds to a session's connection. */
export type SessionOptions = {
  /** Opened from a saved pair: a failed opening forgets the pair instead of logging out. */
  readonly restoring?: boolean;
  /** Defer problem details, standings and clarifications until the first full status read. */
  readonly shouldDeferDiscovery?: boolean;
  /** The catalog's rule for the status read that opening performs. */
  readonly retryCatalogStatus?: RetryCatalogStatus;
  /** Name the participant under the caller's rule instead of the judge's form. */
  readonly resolveUser?: (
    fallback: UserIdentity,
    readName: () => Promise<UserIdentity>,
  ) => Promise<UserIdentity>;
  /** The contest's title as the account's catalog names it, when the judge names it by number. */
  readonly accountContestTitle?: string;
};
type Context = SessionOptions & {
  ref: ContestRef;
  user: UserIdentity;
  transport: Transport;
  observe: Observe;
  available: AvailabilityCache;
  /** Skip legacy standings discovery and reads when the host supplies its own results. */
  skipStandings?: boolean;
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

function statementReader({
  api,
  context,
  auth,
  problemSummary,
}: {
  readonly api: ReturnType<typeof client>;
  readonly context: Context;
  readonly auth: ReturnType<typeof credentials>;
  readonly problemSummary: (
    id: ProblemId,
  ) => undefined | { readonly shortName: string; readonly title?: string };
}): ContestSession["statement"] {
  return async (id, signal) =>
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
        const problem = problemSummary(id);
        const result = decodeStatement(cleaned, res.headers.get("content-type") ?? "", {
          base: entryUrl(context.ref.instance),
          ...(problem !== undefined && { problem }),
        });
        if (result.format === "markdown") {
          context.observe("markdownStatements", "yes");
        }
        return result;
      },
      signal,
    );
}

function sessionReads(
  api: ReturnType<typeof client>,
  context: Context,
  {
    auth,
    knownRuns,
    problemSummary,
  }: {
    readonly auth: ReturnType<typeof credentials>;
    readonly knownRuns: Set<RunId>;
    readonly problemSummary: (
      id: ProblemId,
    ) => undefined | { readonly shortName: string; readonly title?: string };
  },
) {
  let depth: ProtocolDepth = "verdict";
  const readSource = runSource(api);
  const run: ContestSession["run"] = async (id, request) => {
    const { includeSource, signal } = parseRunRequest(request);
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
    knownRuns.add(result.id);
    if (depth === "verdict" || result.protocolDepth === "testData") {
      depth = result.protocolDepth;
    }
    const inline = inlineEvidence(result);
    if (inline !== "unknown") {
      context.observe("inlineTests", inline);
    }
    if (!includeSource) {
      return result;
    }
    const { source, error } = await readSource(id, signal);
    if (source !== undefined) {
      return { ...result, source };
    }
    return error === undefined ? result : { ...result, sourceError: error };
  };
  return {
    run,
    statement: statementReader({ api, context, auth, problemSummary }),
    depth: () => depth,
  };
}

const buildLegacyTable = (
  parts: {
    api: ReturnType<typeof client>;
    auth: ReturnType<typeof credentials>;
    data: Awaited<ReturnType<typeof contestData>>;
    ctx: Context;
  },
  beginRead: ReturnType<typeof pageDiscovery>["beginRead"],
) => ({
  api: parts.api,
  credentials: parts.auth.read,
  ref: parts.ctx.ref,
  userId: parts.ctx.user.id,
  selfName: parts.ctx.user.displayName,
  selfLogin: parts.ctx.user.login,
  available: parts.ctx.available,
  contest: parts.data.standingsStatus,
  beginRead,
});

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
  const tablePage = pageDiscovery();
  const inboxPage = pageDiscovery();
  const table = buildLegacyTable(parts, tablePage.beginRead);
  const messages = {
    api,
    credentials: auth.read,
    base: entryUrl(ctx.ref.instance),
    startedAt: () => data.current().flags.startedAt,
    beginRead: inboxPage.beginRead,
  };
  const standings = ctx.skipStandings === true ? undefined : standingsFeature(table);
  const clars = clarsFeature(messages);
  const refresh = async (s?: AbortSignal) => {
    const phase = data.current().status.phase;
    const probeTable = async (p: Phase, sig: AbortSignal) => await probeStandings(table, p, sig);
    const probeInbox = async (_p: Phase, sig: AbortSignal) => ({
      visible: await hasClarsPage(messages, sig),
      expiresAt: Date.now() + AVAILABILITY_TTL_MS,
    });
    await Promise.all([
      standings === undefined ? undefined : tablePage.refresh(probeTable, phase, s),
      inboxPage.refresh(probeInbox, phase, s),
    ]);
  };
  if (ctx.shouldDeferDiscovery !== true) {
    await refresh(signal);
  }
  return {
    standings: () => (tablePage.visible() ? standings : undefined),
    clars: () => (inboxPage.visible() ? clars : undefined),
    status: async (request?: StatusRequest) => {
      const status = await data.status(request);
      if (request?.summary !== undefined) {
        return status;
      }
      await refresh(request?.signal);
      return data.current().status;
    },
  };
}

function sessionConnection(ctx: Context, pair: SessionPair) {
  const auth = credentials(pair);
  const api = client({ ...ctx, instance: ctx.ref.instance }, auth.read);
  const logout: ContestSession["logout"] = async (s) => {
    const response = api.json({ action: "logout" }, () => undefined, s);
    auth.clear();
    await response;
  };
  return { auth, api, logout };
}

const sessionUser = async (
  ctx: Context,
  { api, pair, title }: { api: ReturnType<typeof client>; pair: SessionPair; title: string },
  signal?: AbortSignal,
) => {
  const contestTitle = title === ctx.ref.contestId ? (ctx.accountContestTitle ?? title) : title;
  const readName = async () =>
    await participantName(api, { pair, user: ctx.user, contestTitle }, signal);
  return await (ctx.resolveUser === undefined ? readName() : ctx.resolveUser(ctx.user, readName));
};

export async function openSession(
  ctx: Context,
  pair: SessionPair,
  signal?: AbortSignal,
): Promise<EjudgeSession> {
  const { auth, api, logout } = sessionConnection(ctx, pair);
  try {
    const data = await contestData(api, ctx, signal);
    const user = await sessionUser(ctx, { api, pair, title: data.current().status.title }, signal);
    const knownRuns = new Set<RunId>();
    const reads = sessionReads(api, ctx, {
      auth,
      knownRuns,
      problemSummary: (id) => data.current().status.problems.find((problem) => problem.id === id),
    });
    const binary = files(api);
    const legacy = await legacyFeatures({ api, auth, data, ctx: { ...ctx, user } }, signal);
    const session: EjudgeSession = {
      runMessages: async (id, s) =>
        await api.json(
          { action: "run-messages-json", params: { run_id: numericId(id, true) } },
          (r) => decodeMessages(r.result),
          s,
        ),
      ref: ctx.ref,
      refreshProblemCapabilities: data.refreshProblemCapabilities,
      logout,
      user,
      status: legacy.status,
      ...(ctx.shouldDeferDiscovery === true && { hasDeferredDiscovery: true as const }),
      compilerOptions: compilerOptions(api, data.languages, auth.read),
      problem: data.problem,
      ...submissions(api, data.forgetResults, knownRuns),
      run: reads.run,
      statement: reads.statement,
      attachment: binary.attachment,
      get protocolDepth() {
        return reads.depth();
      },
    };
    checkAborted(signal);
    // Standings, clarifications, deadlines and test data are known only once discovery or a run read has
    // happened, so they are read when asked. They stay outside the literal: its optional properties cannot
    // hold `undefined`, which is what such a getter returns while the feature is unknown.
    return Object.defineProperties(session, {
      standings: { enumerable: true, get: legacy.standings },
      clars: { enumerable: true, get: legacy.clars },
      deadlines: { enumerable: true, get: () => data.deadlines },
      runTest: {
        enumerable: true,
        get: () => (reads.depth() === "testData" ? binary.runTest : undefined),
      },
    });
  } catch (error) {
    if (ctx.restoring === true) {
      auth.clear();
    } else {
      await Promise.allSettled([logout()]);
    }
    throw error;
  }
}
