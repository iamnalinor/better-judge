import { JSDOM } from "jsdom";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { problemId, runId } from "@better-judge/contract";

import type { Client } from "../src/client/ejudge-client.ts";

import { serverClock } from "../src/client/server-clock.ts";
import { files } from "../src/session/files.ts";
import { runSource } from "../src/session/run-source.ts";

const BYTE_ORDER_MARK = "\u{FEFF}";

beforeAll(() => {
  const dom = new JSDOM();
  vi.stubGlobal("document", dom.window.document);
  return () => {
    dom.window.close();
    vi.unstubAllGlobals();
  };
});

function fileResponse(payload: string, init: ResponseInit = {}) {
  const response = new Response(payload, init);
  const bytes = vi.fn(async () => new Uint8Array(await response.arrayBuffer()));
  const text = vi.fn(async () => await response.text());
  const api: Client = {
    clock: serverClock(),
    read: async (_call, consume) =>
      await consume({
        status: response.status,
        headers: response.headers,
        url: "https://judge.invalid/cgi-bin/new-client",
        bytes,
        text,
      }),
    json: () => {
      throw new Error("Expected file request");
    },
  };
  return { api: files(api), bytes, text, source: runSource(api) };
}

const get = async (fixture: ReturnType<typeof fileResponse>) =>
  await fixture.api.attachment(problemId("1"), "file");

describe("binary CGI responses", () => {
  it("reuses source for the same submission and respects a permanent judge refusal", async () => {
    const id = runId("15");
    const source = fileResponse("#error intentional\n", {
      headers: { "content-type": "text/plain" },
    });
    await expect(source.source(id)).resolves.toEqual({ source: "#error intentional\n" });
    await expect(source.source(id)).resolves.toEqual({ source: "#error intentional\n" });
    expect(source.bytes).toHaveBeenCalledTimes(1);
    const refused = fileResponse('{"ok":false,"error":{"symbol":"ERR_SOURCE_VIEW_DISABLED"}}', {
      headers: { "content-type": "text/json" },
    });
    await expect(refused.source(id)).resolves.toEqual({});
    await expect(refused.source(id)).resolves.toEqual({});
    expect(refused.bytes).toHaveBeenCalledTimes(1);
  });

  it("rejects a login page but accepts the same HTML as a source attachment", async () => {
    const html = '<form><input type="password"></form>';
    const id = runId("15");
    const page = fileResponse(html, { headers: { "content-type": "text/html" } });
    await expect(page.source(id)).rejects.toMatchObject({ kind: "sessionExpired" });

    const file = fileResponse(html, {
      headers: { "content-type": "text/html", "content-disposition": "attachment" },
    });
    await expect(file.source(id)).resolves.toEqual({ source: html });
  });

  it("reads JSON source attachments and surfaces partial or gateway failures without caching", async () => {
    const id = runId("15");
    const jsonAttachment = fileResponse('{"ok":false,"solution":1}\n', {
      headers: {
        "content-type": "application/json",
        "content-disposition": 'attachment; filename="solution.json"',
      },
    });
    await expect(jsonAttachment.source(id)).resolves.toEqual({
      source: '{"ok":false,"solution":1}\n',
    });

    const partial = fileResponse("print(1)\n", {
      status: 206,
      headers: {
        "content-type": "text/plain",
        "content-range": "bytes 0-8/22",
      },
    });
    await expect(partial.source(id)).resolves.toMatchObject({
      error: { kind: "protocol", uiDiagnostic: "invalid reply" },
    });

    const gatewayJson = fileResponse('{"error":"busy"}', {
      status: 429,
      headers: { "content-type": "application/json" },
    });
    await expect(gatewayJson.source(id)).resolves.toMatchObject({
      error: { kind: "rateLimited", httpStatus: 429 },
    });
  });

  it.each([
    {
      mime: "text/html",
      payload: `${BYTE_ORDER_MARK}<form><input type="password"></form>\n`,
      disposition: undefined,
    },
    {
      mime: "Application/JSON; charset=utf-8",
      payload: '{"ok":false,"server_time":5,"error":{"symbol":"ERR_INV_RUN_ID"}}\r\n',
      disposition: 'attachment; filename="file.json"',
    },
    { mime: "application/json", payload: '{"reading":"ёж","ok":false}\n', disposition: undefined },
  ])("returns exact bytes for $mime attachments", async ({ mime, payload, disposition }) => {
    const headers = new Headers({ "content-type": mime });
    if (disposition !== undefined) {
      headers.set("content-disposition", disposition);
    }
    const fixture = fileResponse(payload, { headers });
    const blob = await get(fixture);
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(new TextEncoder().encode(payload));
    expect(blob.type).toBe(mime.toLowerCase());
    expect(fixture.bytes).toHaveBeenCalledTimes(1);
    expect(fixture.text).not.toHaveBeenCalled();
  });

  it.each([
    [403, "forbidden"],
    [404, "notFound"],
  ] as const)("retains HTTP %s for HTML responses", async (status, kind) => {
    const fixture = fileResponse("<html>Gateway error</html>", {
      status,
      headers: { "content-type": "text/html" },
    });
    await expect(get(fixture)).rejects.toMatchObject({
      kind,
      message: `${kind} (HTTP ${status})`,
    });
    expect(fixture.bytes).not.toHaveBeenCalled();
  });

  it.each(["<title> []: Error: Invalid session</title>", '<form><input type="password"></form>'])(
    "recognizes a CGI session page",
    async (payload) => {
      const fixture = fileResponse(payload, {
        headers: { "content-type": "text/html; charset=utf-8" },
      });
      await expect(get(fixture)).rejects.toMatchObject({ kind: "sessionExpired" });
      expect(fixture.bytes).toHaveBeenCalledTimes(1);
      expect(fixture.text).not.toHaveBeenCalled();
    },
  );

  it("keeps business errors and binary success for run-test-json", async () => {
    const rejected = fileResponse(
      '{"ok":false,"server_time":123,"error":{"symbol":"ERR_INV_RUN_ID"}}',
      { headers: { "content-type": "text/json" } },
    );
    await expect(rejected.api.runTest?.(runId("15"), 1, "input")).rejects.toMatchObject({
      kind: "notFound",
      notice: "invalidRun",
    });
    expect(rejected.bytes).toHaveBeenCalledTimes(1);
    expect(rejected.text).not.toHaveBeenCalled();
    const successful = fileResponse("", {
      headers: { "content-type": "application/octet-stream" },
    });
    await expect(successful.api.runTest?.(runId("15"), 1, "output")).resolves.toEqual(
      new Uint8Array(),
    );
    expect(successful.bytes).toHaveBeenCalledTimes(1);
  });
});

it("preserves HTML attachments including login-like content after the CGI header", async () => {
  const html = '<form><input type="password"></form>\n';
  const file = await get(
    fileResponse(`Content-type: text/html\n\n${html}`, {
      headers: { "content-type": "application/json" },
    }),
  );
  expect(file.type).toBe("text/html");
  expect(await file.text()).toBe(html);
});

it.each([
  "<title> []: Error: Invalid session</title>",
  "<title> []: Ошибка: Неверный идентификатор сессии.</title>",
  '<form><input name="login"><input name="password" type="password"><input name="contest_id"></form>',
])("recognizes bare HTML session pages without a CGI header", async (html) => {
  await expect(
    get(fileResponse(html, { headers: { "content-type": "text/html" } })),
  ).rejects.toMatchObject({ kind: "sessionExpired" });
});

it("preserves a normal HTML file if the transport adds a charset", async () => {
  const html = '<form><input name="email"></form>\r\n';
  const file = await get(
    fileResponse(html, { headers: { "content-type": "text/html; charset=utf-8" } }),
  );
  expect(await file.text()).toBe(html);
});
