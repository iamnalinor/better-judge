import { vi } from "vitest";

import { startBackground } from "../../src/background/start-background.ts";
import { appSearch } from "../../src/domain/app-address.ts";
import { createFakeBrowser, EXTENSION_URL } from "./fake-browser.ts";

export const PATTERN = "https://judge.example/*";
export const address = {
  instance: { origin: "https://judge.example", entryPath: "/cgi-bin/new-client" },
  contestId: "7",
};
export const TAB = { id: 3, url: "https://judge.example/cgi-bin/new-client?contest_id=7" };
export const intent = { address, token: "doc", tabId: TAB.id };
export const start = (origins?: readonly string[]) => {
  const browser = createFakeBrowser(origins);
  const execute = browser.api.scripting.executeScript;
  vi.spyOn(browser.api.scripting, "executeScript").mockImplementation(async (injection) =>
    injection.files?.[0] === "/detect.js"
      ? [
          {
            documentId: "first",
            result: { kind: "contest", token: "doc", name: "", search: appSearch(address) },
          },
        ]
      : await execute(injection),
  );
  const { initializeLocale } = startBackground(browser.api);
  const takeFailure = async () => {
    const respond = vi.fn();
    browser.api.runtime.onMessage.emit(
      "take-background-error",
      { id: browser.api.runtime.id, url: `${EXTENSION_URL}/popup.html` },
      respond,
    );
    await settle();
    return respond.mock.calls[0]?.[0] as unknown;
  };
  return { ...browser, initializeLocale, takeFailure };
};
export const settle = async () => {
  await vi.advanceTimersByTimeAsync(0);
};

export const send = async (api: ReturnType<typeof start>["api"], message: unknown, sender = {}) => {
  const respond = vi.fn<(answer: unknown) => void>();
  const own = { id: api.runtime.id, url: `${EXTENSION_URL}/popup.html` };
  const [isHeard] = api.runtime.onMessage.emit(message, { ...own, ...sender }, respond);
  await settle();
  return isHeard === true || respond.mock.calls.length > 0 ? respond.mock.calls : "ignored";
};
