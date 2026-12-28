// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { type HttpResponse, providerError, type Transport } from "@better-judge/contract";

import { createJudgeApp } from "../src/app/create-judge-app.ts";
import { JudgeScreens } from "../src/app/judge-screens.tsx";
import { ACCOUNT_KEY_PREFIX, accountStorageKey, APP_PREFIX } from "../src/domain/app-keys.ts";
import { pageParticipant } from "../src/page/judge-page.ts";
import { openAppStorage } from "../src/storage/app-storage.ts";
import { createLocalArea } from "./support/fake-browser.ts";

const { sendRequest } = vi.hoisted(() => ({
  sendRequest: vi.fn<Transport["send"]>(),
}));

vi.mock("@wxt-dev/browser", () => ({
  browser: {
    runtime: {
      getURL: (path: string) => `chrome-extension://test${path}`,
      sendMessage: vi.fn().mockResolvedValue(true),
    },
    permissions: { contains: vi.fn().mockResolvedValue(true) },
  },
}));

vi.mock("@better-judge/transport-ext", async (importOriginal) => {
  const actual: Record<string, unknown> = await importOriginal();
  return {
    ...actual,
    createExtTransport: (): Transport => ({ kind: "ext", send: sendRequest }),
  };
});

vi.mock("@better-judge/runner", () => ({
  createRunner: () => ({ dispose: vi.fn(), run: vi.fn() }),
}));

const instance = { origin: "https://judge.example", entryPath: "/cgi-bin/new-client" };
const storageKey = accountStorageKey(instance);
const fullKey = APP_PREFIX + storageKey;
const pair = { SID: "0123456789abcdef", EJSID: "fedcba9876543210" };
const savedSnapshot = (login = "alice", displayName = "Alice Smith") =>
  JSON.stringify({
    instance,
    user: { id: `u-${login}`, login, displayName },
    pair,
  });

const jsonResponse = (body: unknown): HttpResponse => {
  const encoded = JSON.stringify(body);
  return {
    status: 200,
    headers: new Headers({ "content-type": "application/json" }),
    url: `${instance.origin}/cgi-bin/new-register`,
    text: () => Promise.resolve(encoded),
    bytes: () => Promise.resolve(new TextEncoder().encode(encoded)),
  };
};

const installFakeStorage = async (initial: Record<string, unknown> = {}) => {
  const area = createLocalArea(initial);
  const mirror = await openAppStorage(
    { storage: { local: area.local } },
    {
      onExternalChange: (name) => {
        if (name.startsWith(ACCOUNT_KEY_PREFIX)) {
          globalThis.dispatchEvent(new StorageEvent("storage", { key: name }));
        }
      },
      onUnsaved: () => undefined,
      report: () => undefined,
      write: async (name, value) => {
        if (value === null) {
          await area.local.remove(APP_PREFIX + name);
        } else {
          await area.local.set({ [APP_PREFIX + name]: value });
        }
      },
    },
  );
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: mirror });
  return { area, mirror };
};

beforeEach(() => {
  sendRequest.mockReset();
  history.replaceState(null, "", "/app.html#/");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

test("restores a saved account across reloads and clears storage on logout", async () => {
  const { area } = await installFakeStorage({ [fullKey]: savedSnapshot() });
  sendRequest.mockImplementation(({ body }) => {
    const action = body instanceof URLSearchParams ? body.get("action") : "";
    return Promise.resolve(
      jsonResponse({
        ok: true,
        result: action === "user-contests-json" ? { contests: [{ id: 7, name: "Contest 7" }] } : {},
      }),
    );
  });

  const { app, accountRestore, dispose } = createJudgeApp(instance);
  expect(accountRestore.shouldRestore).toBe(true);
  await accountRestore.restore(new AbortController().signal);
  expect(app.account?.getUser()?.login).toBe("alice");
  expect(area.saved.has(fullKey)).toBe(true);

  await app.logoutAll();
  await waitFor(() => {
    expect(area.saved.has(fullKey)).toBe(false);
  });
  dispose();
});

test("forgets an expired session on restore and shows login", async () => {
  const { area } = await installFakeStorage({ [fullKey]: savedSnapshot() });
  sendRequest.mockImplementation(({ body }) => {
    const action = body instanceof URLSearchParams ? body.get("action") : "";
    return Promise.resolve(
      jsonResponse(
        action === "user-contests-json"
          ? { ok: false, error: { num: 148, symbol: "ERR_INV_SESSION" } }
          : { ok: true, result: {} },
      ),
    );
  });

  render(<JudgeScreens address={{ instance }} />);
  await waitFor(() => {
    expect(screen.getByRole("button", { name: "Войти" })).toBeTruthy();
  });
  await waitFor(() => {
    expect(area.saved.has(fullKey)).toBe(false);
  });
});

test("preserves saved session on network failure, retries, and allows signing in again", async () => {
  const { area } = await installFakeStorage({ [fullKey]: savedSnapshot() });
  sendRequest.mockRejectedValue(providerError({ kind: "offline", retryable: true }, "offline"));

  render(<JudgeScreens address={{ instance }} />);
  await waitFor(() => {
    expect(screen.getByRole("button", { name: "Войти заново" })).toBeTruthy();
  });
  expect(area.saved.has(fullKey)).toBe(true);
  const callsBeforeRetry = sendRequest.mock.calls.length;

  fireEvent.click(screen.getByRole("button", { name: "Повторить" }));
  await waitFor(() => {
    expect(sendRequest.mock.calls.length).toBeGreaterThan(callsBeforeRetry);
  });
  expect(area.saved.has(fullKey)).toBe(true);

  fireEvent.click(screen.getByRole("button", { name: "Войти заново" }));
  await waitFor(() => {
    expect(screen.getByRole("button", { name: "Войти" })).toBeTruthy();
  });
  await waitFor(() => {
    expect(area.saved.has(fullKey)).toBe(false);
  });
});

test("skips restoring saved session when another participant is signed in on the eJudge page", async () => {
  await installFakeStorage({ [fullKey]: savedSnapshot("alice", "Alice Smith") });
  document.title = "Bob Jones [Contest 7]: Contest status";
  document.body.innerHTML =
    '<link href="/unpriv3.css"><a href="/cgi-bin/new-client?SID=0123456789abcdef&action=2">Status</a>';
  const siteUser = pageParticipant(document, new URL("https://judge.example/cgi-bin/new-client"));
  expect(siteUser).toBe("Bob Jones");

  const { accountRestore, dispose } = createJudgeApp(instance, siteUser);
  expect(accountRestore.shouldRestore).toBe(false);
  expect(sendRequest).not.toHaveBeenCalled();
  dispose();

  const matching = createJudgeApp(instance, "Alice Smith");
  expect(matching.accountRestore.shouldRestore).toBe(true);
  matching.dispose();
});

test("synchronizes logout and login across tabs via storage.local events", async () => {
  const { area } = await installFakeStorage({ [fullKey]: savedSnapshot("alice") });
  sendRequest.mockImplementation(({ body }) => {
    const action = body instanceof URLSearchParams ? body.get("action") : "";
    return Promise.resolve(
      jsonResponse({ ok: true, result: action === "user-contests-json" ? { contests: [] } : {} }),
    );
  });

  const { app, accountRestore, dispose } = createJudgeApp(instance);
  await accountRestore.restore(new AbortController().signal);
  expect(app.account?.getUser()?.login).toBe("alice");

  await area.local.remove(fullKey);
  await waitFor(() => {
    expect(app.account?.getUser()).toBeUndefined();
  });

  await area.local.set({ [fullKey]: savedSnapshot("bob", "Bob Jones") });
  await waitFor(() => {
    expect(app.account?.getUser()?.login).toBe("bob");
  });
  dispose();
});
