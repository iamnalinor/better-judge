// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  type ClarificationQuestion,
  type ClarsFeature,
  type HttpRequest,
  problemId,
  providerError,
  type Transport,
} from "@better-judge/contract";

import type { ContestState } from "../src/session/contest-status.ts";

import { client } from "../src/client/ejudge-client.ts";
import { pausedClient } from "../src/client/paused-client.ts";
import { clarsFeature } from "../src/session/clars-feature.ts";

const instance = { origin: "https://judge.invalid", entryPath: "/cgi-bin/new-client" };
const SID = "a".repeat(16);
const EJSID = "b".repeat(16);
const pair = { SID, EJSID };
const endRead = () => undefined;
const TEXT = "Могут ли числа быть отрицательными?\nИ нулевыми?";
const question = { problemId: problemId("2"), body: TEXT };

const actionOf = ({ body }: HttpRequest): string => {
  const action = body?.get("action");
  return typeof action === "string" ? action : "";
};

const field = ({ body }: HttpRequest, name: string): string => {
  const value = body?.get(name);
  return typeof value === "string" ? value : "";
};
const escapeHtml = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;");
const html = (markup: string) =>
  new Response(markup, { headers: { "content-type": "text/html; charset=utf-8" } });
/** What both supported releases print for an accepted question. */
const accepted = () =>
  new Response(
    `Set-Cookie: EJSID=${EJSID}; Path=/\nLocation: ${instance.origin}?SID=${SID}&action=142\n\n`,
    { headers: { "content-type": "text/json" } },
  );
const rejected = (num: number, symbol: string) =>
  Response.json({ ok: false, server_time: 1, error: { num, symbol } });

const contestIn = (phase: ContestState["status"]["phase"]): ContestState =>
  // The feature reads only these fields.
  ({
    flags: { startedAt: 0 },
    status: { phase, problems: [{ id: problemId("2"), shortName: "B", title: "Sum" }] },
  }) as unknown as ContestState;

/** Stores every question it gets: eJudge has no protection from duplicates. */
function judge(phase: ContestState["status"]["phase"] = "running") {
  return judgeAt(phase, instance);
}

function judgeAt(
  phase: ContestState["status"]["phase"],
  target: { readonly origin: string; readonly entryPath: string },
) {
  const stored: { subject: string; text: string }[] = [];
  const add = (request: HttpRequest) => {
    const prefix = field(request, "prob_id") === "2" ? "B: " : "";
    stored.push({
      subject: `${prefix}${field(request, "subject")}`,
      text: field(request, "text").trimEnd(),
    });
  };

  const list = () => {
    const rows = stored.map(
      ({ subject }, id) => `<tr><td>${String(id)}</td><td>U</td><td>0:00:10</td><td>9</td>
      <td>alice</td><td><b>judges</b></td><td>${escapeHtml(subject)}</td><td></td></tr>`,
    );
    return html(`<a class="menu" href="?action=141">Submit clar</a>
      <table><tr><td id="probNavTaskArea"><div><table class="table">
      <tr>${'<th class="b1"></th>'.repeat(8)}</tr>${rows.toReversed().join("")}</table>
      <a href="?all_clars=0">View last 15</a></div></td></tr></table>`);
  };

  const read = (request: HttpRequest) => {
    const id = field(request, "clar_id");
    const message = stored[Number(id)] ?? { subject: "", text: "" };
    const cells = [id, "0:00:10", "9", "alice", "judges", escapeHtml(message.subject)];
    const rows = cells.map((cell) => `<tr><td></td><td>${cell}</td></tr>`).join("");
    return html(`<table class="table-14">${rows}</table>
      <pre class="message">Subject: ${escapeHtml(message.subject)}\n\n${escapeHtml(message.text)}\n</pre>`);
  };
  const replies: Record<string, (request: HttpRequest) => Response> = {
    "submit-clar": (request) => {
      add(request);
      return accepted();
    },
    "view-clars": list,
    "view-clar": read,
  };
  // eslint-disable-next-line @typescript-eslint/require-await -- A failing reply must reject, as a transport does.
  const send = vi.fn(async (request: HttpRequest) => {
    const reply = replies[actionOf(request)];
    if (reply === undefined) {
      throw new Error("Unexpected request");
    }
    return reply(request);
  });
  const transport: Transport = {
    kind: "fetch",
    send: async (request) => {
      const res = await send(request);
      return {
        status: res.status,
        url: request.url,
        headers: res.headers,
        text: res.text.bind(res),
        bytes: async () => new Uint8Array(await res.arrayBuffer()),
      };
    },
  };
  const api = client({ instance: target, transport, observe: vi.fn() }, () => pair);
  const feature = clarsFeature({
    api: pausedClient(api),
    base: new URL(target.entryPath, target.origin),
    beginRead: () => endRead,
    contest: () => contestIn(phase),
    credentials: () => pair,
  });
  const sent = () => send.mock.calls.filter(([r]) => actionOf(r) === "submit-clar").length;
  return { add, ask: asker(feature), feature, replies, sent, stored };
}

const asker =
  (feature: ClarsFeature) =>
  async (input: ClarificationQuestion = question): Promise<void> => {
    await feature.ask?.(input);
  };

const lose = (): never => {
  throw new TypeError("Failed to fetch");
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance", "Date"] });
});
afterEach(() => {
  vi.useRealTimers();
});
/** How the sending ended, with the pauses of the search skipped. */
const outcome = async (task: Promise<unknown>): Promise<unknown> => {
  const [settled] = await Promise.all([
    Promise.allSettled([task]),
    vi.advanceTimersByTimeAsync(11_000),
  ]);
  return settled[0].status === "fulfilled" ? "sent" : settled[0].reason;
};
/** "Subject: B: S\n\n" and the final line break take 16 bytes more. */
const sized = (length: number) => ({
  problemId: problemId("2"),
  subject: "S",
  body: "x".repeat(length),
});

describe("asking the jury", () => {
  it("sends the problem and a subject made from the first words", async () => {
    const { ask, stored } = judge();
    await ask();
    await ask({ body: "Коротко" });
    await ask({ body: "Текст\r\nвторой", subject: "  Своя \n тема " });
    expect(stored).toEqual([
      { subject: "B: Могут ли числа быть отрицательными? И…", text: TEXT },
      { subject: "Коротко", text: "Коротко" },
      { subject: "Своя тема", text: "Текст\nвторой" },
    ]);
  });

  it("finds a question whose reply was lost and sends nothing again", async () => {
    const { add, ask, replies, sent, stored } = judge();
    await ask();
    replies["submit-clar"] = (request) => {
      add(request);
      return lose();
    };
    expect(await outcome(ask())).toBe("sent");
    expect(sent()).toBe(2);
    expect(stored).toHaveLength(2);
  });

  it("reports the exact pre-send ids and recovers a question starting with a quotation", async () => {
    const { add, ask, feature, replies, sent } = judge();
    await ask();
    const snapshot = vi.fn();
    replies["submit-clar"] = (request) => {
      expect(snapshot).toHaveBeenCalledWith(["0"]);
      add(request);
      return lose();
    };
    const body = "> 0 <= a_i\r\n\r\n    Что с нулём?";
    await expect(
      feature.ask?.({ ...question, body }, undefined, snapshot),
    ).resolves.toBeUndefined();
    expect(sent()).toBe(2);
    const stored = await feature.read("1");
    expect(stored.body).toBe("> 0 <= a_i\n\n    Что с нулём?\n");
    expect(stored.quote).toBeUndefined();
  });

  it("does not claim the same text on another problem", async () => {
    const { ask, replies, sent, stored } = judge();
    replies["submit-clar"] = () => {
      stored.push({ subject: "Other", text: TEXT });
      return lose();
    };
    expect(await outcome(ask())).toMatchObject({ kind: "submitOutcomeUnknown" });
    expect(sent()).toBe(1);
  });

  it("keeps the gateway status when the question did not arrive", async () => {
    const { ask, replies } = judge();
    replies["submit-clar"] = () => new Response("", { status: 502 });
    expect(await outcome(ask())).toMatchObject({
      kind: "protocol",
      httpStatus: 502,
      notice: "questionServerError",
    });
  });

  it("keeps the original gateway error when the list also fails", async () => {
    const { ask, replies, sent } = judge();
    replies["submit-clar"] = () => {
      replies["view-clars"] = () => new Response("", { status: 403 });
      return Response.json(
        { error: { message: `Upstream failed: ${SID} / ${EJSID} / My subject / ${TEXT}` } },
        { status: 502 },
      );
    };
    const error = await outcome(ask({ body: TEXT, subject: "My subject" }));
    expect(error).toMatchObject({
      kind: "submitOutcomeUnknown",
      httpStatus: 502,
      uiDiagnostic: "Upstream failed: [скрыто] / [скрыто] / [скрыто] / [скрыто]",
    });
    expect(sent()).toBe(1);
  });

  it("keeps a plain gateway message when the list rules out delivery", async () => {
    const { ask, replies } = judge();
    replies["submit-clar"] = () => new Response("Bad gateway", { status: 502 });
    expect(await outcome(ask())).toMatchObject({
      kind: "protocol",
      httpStatus: 502,
      uiDiagnostic: "Bad gateway",
    });
  });

  it("does not read through a Retry-After that exceeds the search budget", async () => {
    const { ask, replies, sent } = judge();
    const list = vi.fn(() => new Response("", { status: 429, headers: { "Retry-After": "300" } }));
    replies["submit-clar"] = () => {
      replies["view-clars"] = list;
      return lose();
    };
    expect(await outcome(ask())).toMatchObject({
      kind: "submitOutcomeUnknown",
      retryAfterMs: 300_000,
    });
    expect(list).toHaveBeenCalledTimes(1);
    expect(sent()).toBe(1);
  });

  it.each([
    "proxy error\nLocation: /error",
    "Location: /login\n",
    "Status: 302 Found\nLocation: /login\n",
    "Status: 302 Found\nLocation: /cgi-bin/new-client?action=142\n",
    "Location: /login?action=142\n",
    `Location: /login?SID=${SID}&action=142\n`,
    `Location: /cgi-bin/new-register?SID=${SID}&action=142\n`,
    "Location: https://other.invalid/?action=142\n",
    `Location: https://other.invalid/?SID=${SID}&action=142\n`,
    `Location: http://judge.invalid/?SID=${SID}&action=142\n`,
    `Location: /cgi-bin/new-client?SID=${SID}&action=142&action=4\n`,
    `Location: /cgi-bin/new-client?SID=${"c".repeat(16)}&action=142\n`,
    `Location: /a?SID=${SID}&action=142\nLocation: /b?SID=${SID}&action=142\n`,
  ])("does not take another redirect for a receipt (%j)", async (body) => {
    const { ask, replies } = judge();
    replies["submit-clar"] = () => new Response(body);
    expect(await outcome(ask())).toMatchObject({
      kind: "protocol",
      requestDiagnostic: { status: 200 },
      notice: "questionServerError",
      diagnosticKey: "invalidQuestionResponse",
    });
  });

  it("preserves diagnosticKey when an unreadable HTTP 200 submit-clar remains submitOutcomeUnknown", async () => {
    const { ask, replies } = judge();
    const list = replies["view-clars"];
    let reads = 0;
    replies["submit-clar"] = () => new Response("proxy error\nLocation: /error");
    replies["view-clars"] = (request) => {
      reads += 1;
      if (reads === 1 && list !== undefined) {
        return list(request);
      }
      throw providerError({ kind: "offline", retryable: true }, null);
    };
    expect(await outcome(ask())).toMatchObject({
      kind: "submitOutcomeUnknown",
      requestDiagnostic: { status: 200 },
      diagnosticKey: "invalidQuestionResponse",
    });
  });

  it("accepts a receipt on the entry path or behind a path-stripping proxy", async () => {
    const proxied = {
      origin: "https://judge.invalid",
      entryPath: "/ejudge/3.10.3/cgi-bin/new-client",
    };
    for (const location of [
      `https://judge.invalid?SID=${SID}&action=142`,
      `/ejudge/3.10.3/cgi-bin/new-client?SID=${SID}&action=142`,
      `/cgi-bin/new-client?SID=${SID}&action=142`,
    ]) {
      const { ask, replies } = judgeAt("running", proxied);
      replies["submit-clar"] = () => new Response(`Location: ${location}\n`);
      expect(await outcome(ask())).toBe("sent");
    }
  });

  it("retains a structured rejection without echoing the question", async () => {
    const { ask, replies } = judge();
    replies["submit-clar"] = () =>
      Response.json({
        ok: false,
        server_time: 1,
        error: {
          num: 51,
          symbol: "ERR_CLARLOG_UPDATE_FAILED",
          message: `Write failed: My subject / ${TEXT}`,
        },
      });
    const error = await outcome(ask({ body: TEXT, subject: "My subject" }));
    expect(error).toMatchObject({ uiDiagnostic: "Write failed: [скрыто] / [скрыто]" });
    expect(JSON.stringify(error)).not.toContain("отрицательными");
  });

  it("allows another attempt only when a readable list has no such question", async () => {
    const { ask, replies, sent } = judge();
    // The earlier question with the same text must not pass for the lost one.
    await ask();
    replies["submit-clar"] = lose;
    expect(await outcome(ask())).toMatchObject({
      kind: "offline",
      uiDiagnostic: "TypeError: Failed to fetch",
      notice: "questionDisconnected",
    });
    expect(sent()).toBe(2);
  });

  it.each([4000, 9000])(
    "finds a question that appears %i ms after the lost reply",
    async (delay) => {
      const { add, ask, replies, sent } = judge();
      replies["submit-clar"] = (request) => {
        setTimeout(() => {
          add(request);
        }, delay);
        return lose();
      };
      expect(await outcome(ask())).toBe("sent");
      expect(sent()).toBe(1);
    },
  );

  it("does not take the same text under another subject for the lost question", async () => {
    const { ask, replies, stored } = judge();
    replies["submit-clar"] = () => {
      stored.push({ subject: "B: Лимит памяти", text: TEXT });
      return lose();
    };
    expect(await outcome(ask({ ...question, subject: "Лимит времени" }))).toMatchObject({
      kind: "submitOutcomeUnknown",
    });
  });

  it("stops the search at a rate limit without a header and passes the pause on", async () => {
    const { ask, replies } = judge();
    const list = vi.fn(() => new Response("", { status: 429 }));
    replies["submit-clar"] = () => {
      replies["view-clars"] = list;
      return lose();
    };
    expect(await outcome(ask())).toMatchObject({
      kind: "submitOutcomeUnknown",
      retryAfterMs: 60_000,
    });
    expect(list).toHaveBeenCalledTimes(1);
  });

  it("sends no request about messages during a pause", async () => {
    const { ask, feature, replies, sent } = judge();
    const list = vi.fn(() => new Response("", { status: 429, headers: { "Retry-After": "300" } }));
    replies["view-clars"] = list;
    await expect(feature.list()).rejects.toMatchObject({ retryAfterMs: 300_000 });
    await expect(feature.read("1")).rejects.toMatchObject({ kind: "rateLimited" });
    expect(await outcome(ask())).toMatchObject({ kind: "rateLimited", httpStatus: 429 });
    expect(list).toHaveBeenCalledTimes(1);
    expect(sent()).toBe(0);
  });

  it.each([
    [403, { message: "Incorrect problem number" }],
    [429, { error: { message: "Participant request quota reached" } }],
    [400, { error: "File system is read only" }],
  ])("shows what the server says with HTTP %i", async (status, body) => {
    const { ask, replies } = judge();
    replies["submit-clar"] = () => Response.json(body, { status });
    const text = /[A-Z][\w ]+/u.exec(JSON.stringify(body))?.[0];
    expect(await outcome(ask())).toMatchObject({ httpStatus: status, uiDiagnostic: text });
  });

  it.each([
    ["private question", "private title", "body: text=private question; subject=private title"],
    ["PIN", "Other", "body: text=PIN; subject=Other"],
  ])("hides the whole question in a reflected form (%s)", async (body, subject, message) => {
    const { ask, replies } = judge();
    replies["submit-clar"] = () => Response.json({ message }, { status: 403 });
    expect(await outcome(ask({ body, subject }))).toMatchObject({
      uiDiagnostic: "body: text=[скрыто]; subject=[скрыто]",
    });
  });

  it("does not damage ordinary words that contain a short question", async () => {
    const { ask, replies } = judge();
    replies["submit-clar"] = () =>
      Response.json({ message: "API unavailable: Access denied, PIN" }, { status: 403 });
    expect(await outcome(ask({ body: "PIN", subject: "A" }))).toMatchObject({
      uiDiagnostic: "API unavailable: Access denied, [скрыто]",
    });
    replies["submit-clar"] = () =>
      Response.json({ message: "Unicode processing failed: code" }, { status: 403 });
    expect(await outcome(ask({ body: "code", subject: "Bug" }))).toMatchObject({
      uiDiagnostic: "Unicode processing failed: [скрыто]",
    });
  });

  it.each([
    ["Authorization", "Authorization: Basic DEMO_ONLY", "DEMO_ONLY"],
    ["Cookie", "Cookie: session=COOKIE_SECRET", "COOKIE_SECRET"],
    ["token", "token=TOKEN_SECRET", "TOKEN_SECRET"],
  ])(
    "hides secret values even when the question matches the header name (%s)",
    async (word, message, secret) => {
      const { ask, replies } = judge();
      replies["submit-clar"] = () => {
        replies["view-clars"] = () => new Response("", { status: 403 });
        return Response.json({ message }, { status: 502 });
      };
      const error = await outcome(ask({ body: word, subject: word }));
      expect(JSON.stringify(error)).not.toContain(secret);
    },
  );

  it.each([
    [429, "Too many requests"],
    [503, "Service unavailable"],
  ])(
    "blocks an in-flight read retry once a parallel call learns a Retry-After pause (%i)",
    async (status, body) => {
      const pendingList = Promise.withResolvers<undefined>();
      let listCalls = 0;
      const transport: Transport = {
        kind: "fetch",
        send: async (request) => {
          if (actionOf(request) === "view-clars") {
            listCalls += 1;
            await pendingList.promise;
            throw new TypeError("Failed to fetch");
          }
          const res = new Response(body, { status, headers: { "Retry-After": "300" } });
          return {
            status: res.status,
            headers: res.headers,
            url: request.url,
            text: res.text.bind(res),
            bytes: async () => new Uint8Array(await res.arrayBuffer()),
          };
        },
      };
      const api = pausedClient(client({ instance, transport, observe: vi.fn() }, () => pair));
      const live = clarsFeature({
        api,
        base: new URL(instance.entryPath, instance.origin),
        beginRead: () => endRead,
        contest: () => contestIn("running"),
        credentials: () => pair,
      });
      const first = live.list();
      await expect(live.read("1")).rejects.toMatchObject({ retryAfterMs: 300_000 });
      pendingList.resolve(undefined);
      await expect(first).rejects.toMatchObject({ kind: "rateLimited" });
      expect(listCalls).toBe(1);
    },
  );

  it.each([
    { message: "jury paused", error: null },
    { message: "jury paused", error: 403 },
    { message: "  ", error: { message: "jury paused" } },
    { message: 403, error: "jury paused" },
    { error: { message: "<b>jury paused</b>" } },
  ])("extracts safe gateway fields independently on reads and preflight %j", async (body) => {
    const { ask, feature, replies, sent } = judge();
    const reply = () => Response.json(body, { status: 403 });
    replies["view-clars"] = reply;
    replies["view-clar"] = reply;
    for (const operation of [
      async () => await feature.list(),
      async () => await feature.read("1"),
      ask,
    ]) {
      const error = await outcome(operation());
      expect(error).toMatchObject({ kind: "forbidden" });
      expect((error as { uiDiagnostic?: string }).uiDiagnostic).toBe(
        "message" in body ? "jury paused" : undefined,
      );
    }
    expect(sent()).toBe(0);
  });

  it("keeps gateway failure messages on list and single-message reads without exposing HTML", async () => {
    const { feature, replies } = judge();
    replies["view-clars"] = () => Response.json({ message: "jury paused" }, { status: 403 });
    await expect(feature.list()).rejects.toMatchObject({
      kind: "forbidden",
      httpStatus: 403,
      uiDiagnostic: "jury paused",
    });
    replies["view-clars"] = () =>
      new Response("<html><body>Forbidden</body></html>", {
        status: 403,
        headers: { "content-type": "text/html" },
      });
    let htmlErr: unknown;
    try {
      await feature.list();
    } catch (error) {
      htmlErr = error;
    }
    expect(htmlErr).toMatchObject({ kind: "forbidden", httpStatus: 403 });
    expect((htmlErr as { uiDiagnostic?: string }).uiDiagnostic).toBeUndefined();
    replies["view-clar"] = () =>
      new Response("Slow down", { status: 429, headers: { "content-type": "text/plain" } });
    await expect(feature.read("1")).rejects.toMatchObject({
      kind: "rateLimited",
      httpStatus: 429,
      uiDiagnostic: "Slow down",
    });
  });

  it("sends nothing once the contest no longer takes questions", async () => {
    const { ask, sent } = judge("finished");
    expect(await outcome(ask())).toMatchObject({ kind: "forbidden" });
    expect(sent()).toBe(0);
  });

  it("sends nothing when the caller withdraws the question", async () => {
    const { feature, sent } = judge();
    const withdraw = vi.fn().mockRejectedValue(new Error("taken"));
    await expect(feature.ask?.(question, undefined, withdraw)).rejects.toThrow("taken");
    expect(sent()).toBe(0);
  });

  it("hides an encoded copy of the question in a server message", async () => {
    const { ask, replies } = judge();
    replies["submit-clar"] = (request) => {
      const form = new URLSearchParams({
        subject: field(request, "subject"),
        text: field(request, "text"),
      });
      const encoded = encodeURIComponent(field(request, "text")).toLowerCase();
      replies["view-clars"] = () => new Response("", { status: 403 });
      return Response.json({ message: `Failed ${form.toString()} / ${encoded}` }, { status: 502 });
    };
    const error = await outcome(ask({ body: "private question\nвторая", subject: "my title" }));
    const { uiDiagnostic } = error as { uiDiagnostic?: string };
    expect(uiDiagnostic).toContain("Failed");
    expect(uiDiagnostic).not.toMatch(/private|question|title|%D0/iu);
  });

  it("does not guess when the list cannot be read or holds another new question", async () => {
    const first = judge();
    first.replies["submit-clar"] = () => {
      first.replies["view-clars"] = lose;
      return lose();
    };
    expect(await outcome(first.ask())).toMatchObject({ kind: "submitOutcomeUnknown" });
    const second = judge();
    second.replies["submit-clar"] = (request) => {
      second.add(request);
      second.stored[0] = { subject: "", text: "other" };
      return lose();
    };
    expect(await outcome(second.ask())).toMatchObject({ kind: "submitOutcomeUnknown" });
    expect([first.sent(), second.sent()]).toEqual([1, 1]);
  });

  it("sends nothing when the list cannot be read beforehand", async () => {
    const { ask, replies, sent } = judge();
    replies["view-clars"] = lose;
    expect(await outcome(ask())).toMatchObject({ kind: "offline" });
    expect(sent()).toBe(0);
  });

  it.each([
    [86, "ERR_CLAR_QUOTA_EXCEEDED", "forbidden"],
    [85, "ERR_CLARS_DISABLED", "forbidden"],
    [25, "ERR_CONTEST_ALREADY_FINISHED", "contestNotRunning"],
  ])("names the reason of rejection %i", async (num, symbol, kind) => {
    const { ask, replies, sent } = judge();
    replies["submit-clar"] = () => rejected(num, symbol);
    expect(await outcome(ask())).toMatchObject({ kind, code: symbol });
    expect(sent()).toBe(1);
  });

  it("looks for the question after a page that is not a receipt and hides its tokens", async () => {
    const { ask, replies } = judge();
    replies["submit-clar"] = () => html(`<a href="?SID=${SID}">Clars</a>`);
    const error = await outcome(ask());
    expect(error).toMatchObject({ kind: "protocol", requestDiagnostic: { status: 200 } });
    expect(JSON.stringify(error)).not.toContain(SID);
  });

  it("warns about the usual size limit in bytes", () => {
    const { feature } = judge();
    expect(feature.isLikelyTooLong?.(sized(1008))).toBe(false);
    expect(feature.isLikelyTooLong?.(sized(1009))).toBe(true);
    expect(feature.isLikelyTooLong?.({ body: "ы".repeat(505) })).toBe(true);
  });

  it("offers no questions after the end, although the menu links to the form", async () => {
    await expect(judge("finished").feature.list()).resolves.toMatchObject({ canAsk: false });
    await expect(judge().feature.list()).resolves.toMatchObject({ canAsk: true });
  });

  it("strips HTML markup from structured eJudge error messages", async () => {
    const { ask, replies } = judge();
    replies["submit-clar"] = () =>
      Response.json(
        {
          ok: false,
          server_time: 1,
          error: { num: 85, symbol: "ERR_CLARS_DISABLED", message: "<b>jury paused</b>" },
        },
        { status: 403 },
      );
    const error = await outcome(ask());
    expect(error).toMatchObject({ kind: "forbidden", code: "ERR_CLARS_DISABLED" });
    expect((error as { uiDiagnostic?: string }).uiDiagnostic).toBeUndefined();
  });

  it.each([
    [
      "transport redirect error",
      () => {
        throw providerError({ kind: "protocol", retryable: false }, "unexpected redirect", {
          code: "redirect",
        });
      },
    ],
    [
      "opaque redirect status 0",
      () => {
        const res = new Response("");
        Object.defineProperty(res, "status", { value: 0 });
        return res;
      },
    ],
    ["HTTP 302 redirect", () => new Response("", { status: 302, headers: { location: "/login" } })],
  ])(
    "recovers a question saved before a %s instead of allowing a duplicate",
    async (_label, makeReply) => {
      const { add, ask, replies, sent, stored } = judge();
      replies["submit-clar"] = (request) => {
        add(request);
        return makeReply();
      };
      expect(await outcome(ask())).toBe("sent");
      expect(sent()).toBe(1);
      expect(stored).toHaveLength(1);
    },
  );

  it("aborts cleanly before POST, converts post-send abort to submitOutcomeUnknown, and preserves confirmed receipts", async () => {
    // 1. Pre-send abort during view-clars: nothing sent, throws AbortError.
    const pre = judge();
    const preController = new AbortController();
    preController.abort();
    await expect(pre.feature.ask?.(question, preController.signal)).rejects.toMatchObject({
      name: "AbortError",
    });
    expect(pre.sent()).toBe(0);

    // 2. Mid-POST abort: throws submitOutcomeUnknown with AbortError cause.
    const mid = judge();
    const midController = new AbortController();
    mid.replies["submit-clar"] = () => {
      midController.abort();
      throw new DOMException("Request aborted", "AbortError");
    };
    const midError = await outcome(
      mid.feature.ask?.(question, midController.signal) ?? Promise.resolve(),
    );
    expect(midError).toMatchObject({ kind: "submitOutcomeUnknown" });
    expect((midError as Error).cause).toMatchObject({ name: "AbortError" });
    expect(mid.sent()).toBe(1);

    // 3. Abort during receipt search: throws submitOutcomeUnknown with AbortError cause.
    const duringSearch = judge();
    const searchController = new AbortController();
    duringSearch.replies["submit-clar"] = () => {
      duringSearch.replies["view-clars"] = () => {
        searchController.abort();
        throw new DOMException("Request aborted", "AbortError");
      };
      return lose();
    };
    const searchError = await outcome(
      duringSearch.feature.ask?.(question, searchController.signal) ?? Promise.resolve(),
    );
    expect(searchError).toMatchObject({ kind: "submitOutcomeUnknown" });
    expect((searchError as Error).cause).toMatchObject({ name: "AbortError" });

    // 4. Late abort after server already confirmed the receipt: resolves as sent.
    const late = judge();
    const lateController = new AbortController();
    late.replies["submit-clar"] = (request) => {
      late.add(request);
      lateController.abort();
      return accepted();
    };
    await expect(late.feature.ask?.(question, lateController.signal)).resolves.toBeUndefined();
    expect(late.sent()).toBe(1);
  });
});
