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
        return true;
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

test("skips restoring saved session when another participant or unknown session is on the eJudge page", async () => {
  await installFakeStorage({ [fullKey]: savedSnapshot("alice", "Alice Smith") });
  document.title = "Bob Jones [Contest 7]: Contest status";
  document.body.innerHTML =
    '<link href="/unpriv3.css"><a href="/cgi-bin/new-client?SID=0123456789abcdef&action=2">Status</a>';
  const siteParticipant = pageParticipant(
    document,
    new URL("https://judge.example/cgi-bin/new-client"),
  );
  expect(siteParticipant).toEqual({ kind: "display-name", value: "Bob Jones" });

  const { accountRestore, dispose } = createJudgeApp(instance, siteParticipant);
  expect(accountRestore.shouldRestore).toBe(false);
  expect(sendRequest).not.toHaveBeenCalled();
  dispose();

  // Authenticated page without readable participant header must not restore an arbitrary account.
  document.title = "Custom Contest Status";
  const unknownParticipant = pageParticipant(
    document,
    new URL("https://judge.example/cgi-bin/new-client"),
  );
  expect(unknownParticipant).toEqual({ kind: "authenticated-unknown" });
  const unknownRestore = createJudgeApp(instance, unknownParticipant);
  expect(unknownRestore.accountRestore.shouldRestore).toBe(false);
  unknownRestore.dispose();

  // Explicit login from a sign-in form matches only saved login, never another user's displayName.
  await installFakeStorage({ [fullKey]: savedSnapshot("bob", "alice") });
  const loginMismatch = createJudgeApp(instance, { kind: "login", value: "alice" });
  expect(loginMismatch.accountRestore.shouldRestore).toBe(false);
  loginMismatch.dispose();

  await installFakeStorage({ [fullKey]: savedSnapshot("alice", "Alice Smith") });
  const matching = createJudgeApp(instance, { kind: "display-name", value: "Alice Smith" });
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

test.each(["Повторить", "Войти заново"])(
  "a failed Alice restore cannot use Bob's replacement via %s",
  async (button) => {
    const { area, mirror } = await installFakeStorage({ [fullKey]: savedSnapshot() });
    sendRequest.mockRejectedValue(providerError({ kind: "offline", retryable: true }, "offline"));
    render(
      <JudgeScreens
        address={{ instance }}
        siteParticipant={{ kind: "display-name", value: "Alice Smith" }}
      />,
    );
    const action = await screen.findByRole("button", { name: button });
    const replacement = savedSnapshot("bob", "Bob Jones");
    await area.local.set({ [fullKey]: replacement });
    await waitFor(() => {
      expect(mirror.getItem(storageKey)).toBe(replacement);
    });
    const before = sendRequest.mock.calls.length;
    fireEvent.click(action);
    await screen.findByRole("button", { name: "Войти" });
    expect(sendRequest.mock.calls).toHaveLength(before);
    expect(area.saved.get(fullKey)).toBe(replacement);
  },
);

test("logout invalidates an outstanding catalog before it can restore a user or a key", async () => {
  const { area, mirror } = await installFakeStorage({ [fullKey]: savedSnapshot() });
  const catalog = Promise.withResolvers<HttpResponse>();
  sendRequest.mockReturnValue(catalog.promise);
  const { app, accountRestore, dispose } = createJudgeApp(instance);
  const restoring = accountRestore.restore(new AbortController().signal);
  await waitFor(() => {
    expect(sendRequest).toHaveBeenCalled();
  });
  await area.local.remove(fullKey);
  await waitFor(() => {
    expect(mirror.getItem(storageKey)).toBeNull();
  });
  catalog.resolve(jsonResponse({ ok: true, result: { contests: [] } }));
  await restoring;
  expect(app.account?.getUser()).toBeUndefined();
  expect(area.saved.has(fullKey)).toBe(false);
  dispose();
});

test.each(["alice", "bob"])("a newer pair for %s wins over the previous session", async (login) => {
  const { area, mirror } = await installFakeStorage({ [fullKey]: savedSnapshot() });
  sendRequest.mockResolvedValue(jsonResponse({ ok: true, result: { contests: [] } }));
  const { app, accountRestore, dispose } = createJudgeApp(instance, {
    kind: "login",
    value: "alice",
  });
  await accountRestore.restore(new AbortController().signal);
  const user = app.account?.getUser();
  const next = savedSnapshot(login, login).replace(pair.SID, "aaaaaaaaaaaaaaaa");
  await area.local.set({ [fullKey]: next });
  await waitFor(() => {
    expect(mirror.getItem(storageKey)).toBe(next);
  });
  await waitFor(() => {
    expect(app.account?.getUser()?.login).toBe("alice");
    expect(app.account?.getUser() === user).toBe(login === "bob");
  });
  expect(area.saved.get(fullKey)).toBe(next);
  dispose();
});

test("delayed manual login does not overwrite a newer session written by another tab", async () => {
  const { area, mirror } = await installFakeStorage();
  const loginReply = Promise.withResolvers<HttpResponse>();
  sendRequest.mockImplementation(({ body }) => {
    const action = body instanceof URLSearchParams ? body.get("action") : "";
    return action === "login-json"
      ? loginReply.promise
      : Promise.resolve(jsonResponse({ ok: true, result: { contests: [] } }));
  });
  const { app, dispose } = createJudgeApp(instance, { kind: "login", value: "alice" });
  const signingIn = app.account?.login({ login: "alice", password: "pw" });
  const carol = savedSnapshot("carol", "Carol");
  await area.local.set({ [fullKey]: carol });
  await waitFor(() => {
    expect(mirror.getItem(storageKey)).toBe(carol);
  });
  loginReply.resolve(
    jsonResponse({
      ok: true,
      result: {
        user_id: 1,
        user_login: "alice",
        user_name: "Alice",
        SID: pair.SID,
        EJSID: pair.EJSID,
      },
    }),
  );
  await expect(signingIn).rejects.toThrow(/superseded/u);
  expect(area.saved.get(fullKey)).toBe(carol);
  expect(app.account?.getUser()).toBeUndefined();
  dispose();
});
