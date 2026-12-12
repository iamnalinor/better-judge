// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

import type { Transport } from "@better-judge/contract";

import { createEjudgeProvider } from "../src/index.ts";

const instance = { origin: "https://judge.invalid", entryPath: "/cgi-bin/new-client" };
const base = `${instance.origin}${instance.entryPath}`;
const catalog = `<h2>Select one of available contests</h2>
<table class="b1"><tr><td class="b1">N</td><td class="b1">Contest name</td></tr>
<tr><td class="b1">1</td><td class="b1"><a href="${base}?contest_id=1">BJ Full</a></td></tr>
<tr><td class="b1">2</td><td class="b1"><a href="${base}?contest_id=2">BJ Minimal</a></td></tr>
</table>`;
const invalid = "<title> []: Error: Invalid contest</title><p>Error: Invalid contest</p>";

function providerFor(probe: string, page = probe) {
  const send = vi.fn<Transport["send"]>(
    // eslint-disable-next-line @typescript-eslint/require-await -- The stand computes replies synchronously.
    async (request) => {
      const body = request.body instanceof URLSearchParams ? request.body : undefined;
      const markup = body?.get("action") === "contests-page" ? page : probe;
      return new Response(markup, { headers: { "content-type": "text/html" } });
    },
  );
  return { judge: createEjudgeProvider({ transport: { kind: "fetch", send } }), send };
}

describe("instance catalog availability", () => {
  it("orders implicit catalog checks and explicit probes together", async () => {
    const { judge, send } = providerFor(invalid);
    const slow = Promise.withResolvers<Response>();
    send.mockReturnValueOnce(slow.promise);
    const first = judge.catalog(instance);
    await judge.probe(instance);
    slow.resolve(new Response(catalog));
    await expect(first).resolves.toBeUndefined();
    expect(judge.profile(instance).contestList).toBe("no");
  });

  it("probes an unknown instance and serves the parsed list", async () => {
    const { judge, send } = providerFor(catalog);
    const feature = await judge.catalog(instance);
    expect(feature).toBeDefined();
    expect(await feature?.load()).toEqual([
      { ref: { instance, contestId: "1" }, title: "BJ Full" },
      { ref: { instance, contestId: "2" }, title: "BJ Minimal" },
    ]);
    expect(send.mock.calls.map(([request]) => request.method)).toEqual(["GET", "POST"]);
  });

  it("keeps a published table with only the localized header", async () => {
    const { judge } = providerFor(
      '<table class="b1"><tr><td class="b1">N</td><td class="b1">Название</td></tr></table>',
    );
    const feature = await judge.catalog(instance);
    expect(judge.profile(instance).contestList).toBe("yes");
    await expect(feature?.load()).resolves.toEqual([]);
  });

  it("rejects malformed rows instead of presenting an empty catalog", async () => {
    const { judge } = providerFor(catalog, catalog.replaceAll("contest_id", "unknown"));
    const feature = await judge.catalog(instance);
    await expect(feature?.load()).rejects.toMatchObject({ kind: "protocol" });
  });

  it("returns no feature when the instance hides the contest list", async () => {
    const { judge, send } = providerFor(invalid);
    await expect(judge.catalog(instance)).resolves.toBeUndefined();
    expect(send).toHaveBeenCalledTimes(1);
    // The negative verdict is a profile fact: no second probe happens.
    await expect(judge.catalog(instance)).resolves.toBeUndefined();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("rejects a selection page that loses its table between probe and load", async () => {
    const { judge } = providerFor(catalog, invalid);
    const feature = await judge.catalog(instance);
    expect(feature).toBeDefined();
    await expect(feature?.load()).rejects.toMatchObject({ kind: "protocol" });
  });
});
