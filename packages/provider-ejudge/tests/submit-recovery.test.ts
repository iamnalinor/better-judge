import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type HttpRequest, languageId, problemId, type Transport } from "@better-judge/contract";

import { client } from "../src/client/ejudge-client.ts";
import { submissions } from "../src/session/submissions.ts";

const input = { problemId: problemId("1"), languageId: languageId("23"), source: "print(1)\n" };
const PYTHON = 23;
/** The judge's clock differs from the browser's by a day. */
const CLOCK_OFFSET = 86_400_000;

const actionOf = ({ body }: HttpRequest): string => {
  const action = body?.get("action");
  return typeof action === "string" ? action : "";
};
const lost = () => new TypeError("Failed to fetch");
const failure = (num: number, symbol: string) =>
  Response.json({
    ok: false,
    server_time: Math.floor((Date.now() + CLOCK_OFFSET) / 1000),
    error: { num, symbol },
  });
const success = (result: unknown) =>
  Response.json({
    ok: true,
    server_time: Math.floor((Date.now() + CLOCK_OFFSET) / 1000),
    result,
  });

/** Stores runs the way eJudge does: a copy of the participant's last run on the problem is a duplicate. */
function judge() {
  type Reply = (request: HttpRequest, signal?: AbortSignal) => Promise<Response> | Response;
  type Run = { id: number; lang: number; time: number; source: string };
  const runs: Run[] = [];
  const add = (source: string, { lang = PYTHON, age = 0 } = {}) => {
    const run = { id: runs.length, lang, source, time: Date.now() + CLOCK_OFFSET - age };
    runs.push(run);
    return run;
  };

  const accept = async ({ body }: HttpRequest): Promise<Response> => {
    const file = body?.get("file");
    const source = file instanceof Blob ? await file.text() : "";
    const lang = Number(body?.get("lang_id"));
    const last = runs.at(-1);
    return last?.source === source && last.lang === lang
      ? failure(82, "ERR_DUPLICATE_SUBMIT")
      : success({ run_id: add(source, { lang }).id });
  };
  const replies: Record<string, Reply> = {
    "submit-run": accept,
    "list-runs-json": () =>
      success({
        runs: runs.toReversed().map((run) => ({
          run_id: run.id,
          prob_id: 1,
          status: 0,
          run_time: Math.floor(run.time / 1000),
        })),
      }),
    "run-status-json": ({ body }) => {
      const run = runs[Number(body?.get("run_id"))];
      return run === undefined
        ? failure(70, "ERR_INV_RUN_ID")
        : success({
            run: {
              run_id: run.id,
              prob_id: 1,
              status: 0,
              lang_id: run.lang,
              run_time: Math.floor(run.time / 1000),
              run_time_us: run.time * 1000,
            },
          });
    },
    "download-run": ({ body }) =>
      new Response(runs[Number(body?.get("run_id"))]?.source, {
        headers: { "content-type": "text/plain" },
      }),
  };
  const send = vi.fn<Transport["send"]>(async (request, signal) => {
    const reply = replies[actionOf(request)];
    if (reply === undefined) {
      throw new Error("Unexpected request");
    }
    return await reply(request, signal);
  });
  const onSubmit = vi.fn<() => void>();
  const api = submissions(
    client({
      transport: { kind: "fetch", send },
      instance: { origin: "https://judge.example", entryPath: "/cgi-bin/client" },
      observe: vi.fn(),
    }),
    onSubmit,
  );
  const actions = () => send.mock.calls.map(([request]) => actionOf(request));
  return {
    api,
    runs,
    add,
    accept,
    replies,
    actions,
    onSubmit,
    submitted: () => actions().filter((action) => action === "submit-run").length,
  };
}

/** Runs the timers of the search while its result is awaited. */
async function settle<T>(work: Promise<T>): Promise<T> {
  const [result] = await Promise.allSettled([work, vi.runAllTimersAsync()]);
  if (result.status === "rejected") {
    throw result.reason;
  }
  return result.value;
}

beforeEach(() => {
  vi.useFakeTimers({ now: 1_700_000_000_400 });
});
afterEach(() => {
  vi.useRealTimers();
});

describe("a submission accepted without a receipt", () => {
  it("returns the run when the browser's repeat is rejected as a duplicate", async () => {
    const stand = judge();
    stand.add("print(0)\n", { age: 60_000 });
    stand.replies["submit-run"] = async (request) => {
      await stand.accept(request);
      return await stand.accept(request);
    };
    await expect(settle(stand.api.submit(input))).resolves.toEqual({ runId: "1" });
    expect(stand.runs).toHaveLength(2);
    expect(stand.actions()).toEqual([
      "submit-run",
      "list-runs-json",
      "run-status-json",
      "download-run",
    ]);
    expect(stand.onSubmit).toHaveBeenCalledOnce();
  });

  it("returns the run after a lost connection, even when the server finishes later", async () => {
    const stand = judge();
    stand.replies["submit-run"] = (request) => {
      setTimeout(() => void stand.accept(request), 1500);
      throw lost();
    };
    await expect(settle(stand.api.submit(input))).resolves.toEqual({ runId: "0" });
    expect(stand.submitted()).toBe(1);
    expect(stand.runs).toHaveLength(1);
  });

  it("keeps looking when the first reads fail with the same connection", async () => {
    const stand = judge();
    const list = stand.replies["list-runs-json"];
    stand.replies["submit-run"] = async (request) => {
      await stand.accept(request);
      throw lost();
    };

    stand.replies["list-runs-json"] = async (request) => {
      if (list === undefined || stand.actions().length < 4) {
        throw lost();
      }
      return await list(request);
    };
    await expect(settle(stand.api.submit(input))).resolves.toEqual({ runId: "0" });
    expect(stand.submitted()).toBe(1);
  });

  it("matches a source whose byte order mark the judge dropped", async () => {
    const stand = judge();
    stand.replies["submit-run"] = () => {
      stand.add(input.source);
      throw lost();
    };
    await expect(
      settle(stand.api.submit({ ...input, source: `\u{FEFF}${input.source}` })),
    ).resolves.toEqual({ runId: "0" });
  });

  it("recognizes a new run after the same source was sent before another one", async () => {
    const stand = judge();
    stand.add(input.source, { age: 5000 });
    stand.add("print(0)\n", { age: 3000 });
    stand.replies["submit-run"] = async (request) => {
      await stand.accept(request);
      throw lost();
    };
    await expect(settle(stand.api.submit(input))).resolves.toEqual({ runId: "2" });
  });
});

describe("a submission that cannot be confirmed", () => {
  it.each([
    ["nothing", () => undefined],
    ["another source", (stand: ReturnType<typeof judge>) => stand.add("print(2)\n")],
    ["another language", (stand: ReturnType<typeof judge>) => stand.add(input.source, { lang: 2 })],
    [
      "the same source from before",
      (stand: ReturnType<typeof judge>) => stand.add(input.source, { age: 1100 }),
    ],
    [
      "two identical runs",
      (stand: ReturnType<typeof judge>) => [stand.add(input.source), stand.add(input.source)],
    ],
  ])("stays unknown after a lost connection when the list holds %s", async (_name, arrange) => {
    const stand = judge();
    stand.replies["submit-run"] = () => {
      arrange(stand);
      throw lost();
    };
    await expect(settle(stand.api.submit(input))).rejects.toMatchObject({
      kind: "submitOutcomeUnknown",
      retryable: false,
    });
    expect(stand.submitted()).toBe(1);
    expect(stand.onSubmit).not.toHaveBeenCalled();
  });

  it("reports the participant's own repeat instead of returning the older run", async () => {
    const stand = judge();
    stand.add(input.source, { age: 60_000 });
    await expect(settle(stand.api.submit(input))).rejects.toMatchObject({
      kind: "protocol",
      message: "protocol (ERR_DUPLICATE_SUBMIT)",
      userMessage: "Такое же решение уже отправлено раньше, повторная посылка не создана",
    });
    expect(stand.actions()).toEqual(["submit-run", "list-runs-json"]);
  });

  it.each(["receipt", "run list"])(
    "recognizes an immediate repeat by the %s this session has seen",
    async (known) => {
      const stand = judge();
      if (known === "receipt") {
        await stand.api.submit(input);
      } else {
        stand.add(input.source);
        await stand.api.runs({});
      }
      await expect(settle(stand.api.submit(input))).rejects.toMatchObject({
        message: "protocol (ERR_DUPLICATE_SUBMIT)",
        userMessage: "Такое же решение уже отправлено раньше, повторная посылка не создана",
      });
    },
  );

  it.each([
    [148, "ERR_INV_SESSION", "list-runs-json"],
    [87, "ERR_SOURCE_VIEW_DISABLED", "download-run"],
  ])("keeps the original error when the search ends with %i %s", async (num, symbol, action) => {
    const stand = judge();
    stand.replies[action] = () => failure(num, symbol);
    stand.replies["submit-run"] = async (request) => {
      await stand.accept(request);
      throw lost();
    };
    await expect(settle(stand.api.submit(input))).rejects.toMatchObject({
      kind: "submitOutcomeUnknown",
    });
    expect(stand.actions().at(-1)).toBe(action);

    const repeated = judge();
    repeated.replies[action] = () => failure(num, symbol);
    repeated.replies["submit-run"] = async (request) => {
      await repeated.accept(request);
      return await repeated.accept(request);
    };
    await expect(settle(repeated.api.submit(input))).rejects.toMatchObject({
      message: "protocol (ERR_DUPLICATE_SUBMIT)",
      userMessage: "Такое же решение уже есть на сервере. Проверь список посылок.",
    });
  });

  it("leaves other rejections alone", async () => {
    const stand = judge();
    stand.replies["submit-run"] = () => failure(60, "ERR_INV_PROB_ID");
    await expect(settle(stand.api.submit(input))).rejects.toMatchObject({ kind: "notFound" });
    expect(stand.actions()).toEqual(["submit-run"]);
  });
});

describe.each([
  {
    num: 25,
    symbol: "ERR_CONTEST_ALREADY_FINISHED",
    kind: "contestNotRunning",
    userMessage: "Контест уже завершён",
  },
  {
    num: 78,
    symbol: "ERR_RUN_QUOTA_EXCEEDED",
    kind: "forbidden",
    userMessage: "Квота на посылки исчерпана",
  },
  {
    num: 80,
    symbol: "ERR_PROB_DEADLINE_EXPIRED",
    kind: "forbidden",
    userMessage: "Срок сдачи задачи истёк",
  },
  {
    num: 147,
    symbol: "ERR_PROB_TOO_MANY_ATTEMPTS",
    kind: "forbidden",
    userMessage: "Лимит попыток по задаче исчерпан",
  },
])("a repeat rejected with $num $symbol", ({ num, symbol, kind, userMessage }) => {
  const original = { kind, userMessage, message: `${kind} (${symbol})` };

  it("returns the run that the first copy created", async () => {
    const stand = judge();
    stand.add(input.source, { age: 60_000 });
    stand.add("print(0)\n", { age: 30_000 });
    stand.replies["submit-run"] = async (request) => {
      await stand.accept(request);
      return failure(num, symbol);
    };
    await expect(settle(stand.api.submit(input))).resolves.toEqual({ runId: "2" });
    expect(stand.actions()).toEqual([
      "submit-run",
      "list-runs-json",
      "run-status-json",
      "download-run",
    ]);
  });

  it("stays an ordinary rejection at the cost of one read when the same source is older", async () => {
    const stand = judge();
    stand.add(input.source, { age: 60_000 });
    stand.replies["submit-run"] = () => failure(num, symbol);
    await expect(settle(stand.api.submit(input))).rejects.toMatchObject(original);
    expect(stand.actions()).toEqual(["submit-run", "list-runs-json"]);
    expect(stand.onSubmit).not.toHaveBeenCalled();
  });

  it("does not return the run of the previous submission again", async () => {
    const stand = judge();
    await stand.api.submit(input);
    stand.replies["submit-run"] = () => failure(num, symbol);
    await expect(settle(stand.api.submit(input))).rejects.toMatchObject(original);
    expect(stand.actions()).toEqual(["submit-run", "submit-run", "list-runs-json"]);
  });

  it.each([
    ["denied", 1],
    ["lost", 3],
  ] as const)("keeps the rejection when the search is %s", async (mode, reads) => {
    const stand = judge();
    stand.replies["submit-run"] = async (request) => {
      await stand.accept(request);
      return failure(num, symbol);
    };

    stand.replies["list-runs-json"] = () => {
      if (mode === "lost") {
        throw lost();
      }
      return failure(148, "ERR_INV_SESSION");
    };
    await expect(settle(stand.api.submit(input))).rejects.toMatchObject(original);
    expect(stand.submitted()).toBe(1);
    expect(stand.actions()).toHaveLength(1 + reads);
  });
});

describe("limits of the search", () => {
  it("stops after ten requests", async () => {
    const stand = judge();
    stand.replies["submit-run"] = () => {
      for (const source of ["a", "b", "c"]) {
        stand.add(source);
      }
      throw lost();
    };
    await expect(settle(stand.api.submit(input))).rejects.toMatchObject({
      kind: "submitOutcomeUnknown",
    });
    expect(stand.actions()).toHaveLength(11);
    expect(stand.submitted()).toBe(1);
  });

  it("does not examine a crowd of recent runs", async () => {
    const stand = judge();
    stand.replies["submit-run"] = async (request) => {
      await stand.accept(request);
      for (const source of ["a", "b", "c"]) {
        stand.add(source);
      }
      throw lost();
    };
    await expect(settle(stand.api.submit(input))).rejects.toMatchObject({
      kind: "submitOutcomeUnknown",
    });
    expect(stand.actions()).toEqual(["submit-run", "list-runs-json"]);
  });

  it("gives up on a read that never answers", async () => {
    const stand = judge();
    const deadline = new AbortController();
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(deadline.signal);
    stand.replies["submit-run"] = () => {
      throw lost();
    };

    stand.replies["list-runs-json"] = async (_request, signal) => {
      const { promise, reject } = Promise.withResolvers<Response>();
      signal?.addEventListener("abort", () => {
        reject(new DOMException("Timed out", "TimeoutError"));
      });
      deadline.abort();
      return await promise;
    };
    try {
      await expect(settle(stand.api.submit(input))).rejects.toMatchObject({
        kind: "submitOutcomeUnknown",
      });
      expect(timeout).toHaveBeenCalledWith(10_000);
      expect(stand.actions()).toEqual(["submit-run", "list-runs-json"]);
    } finally {
      timeout.mockRestore();
    }
  });

  it.each(["read", "pause"])("stops at once when cancelled during a %s", async (moment) => {
    const stand = judge();
    const caller = new AbortController();
    stand.replies["submit-run"] = () => {
      throw lost();
    };

    stand.replies["list-runs-json"] = () => {
      if (moment === "read") {
        caller.abort();
      } else {
        setTimeout(() => {
          caller.abort();
        }, 500);
      }
      return success({ runs: [] });
    };
    await expect(settle(stand.api.submit(input, caller.signal))).rejects.toMatchObject({
      name: "AbortError",
    });
    expect(stand.actions()).toEqual(["submit-run", "list-runs-json"]);
  });
});
