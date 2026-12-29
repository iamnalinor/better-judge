import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { appSearch } from "../src/domain/app-address.ts";
import { createHandover } from "../src/page/login-handover.ts";
import { address, PATTERN, send, start, TAB } from "./support/background.ts";
import { EXTENSION_URL } from "./support/fake-browser.ts";

const frame = { url: `${EXTENSION_URL}/app.html`, frameId: 2 };
const LOGIN = { login: "student", password: "s3cret" };
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});
test.each([
  { name: "the judge it was opened for", tab: TAB, answer: LOGIN },
  { name: "a judge whose script has nothing left", tab: TAB, login: undefined },
  { name: "a judge whose script answers with something else", tab: TAB, login: { login: 1 } },
  { name: "a site that has lost its access", tab: TAB, origins: [] },
  { name: "another site", tab: { id: 3, url: "https://evil.example/" } },
  { name: "a tab of its own", tab: { id: 3, url: `${EXTENSION_URL}/app.html` } },
  { name: "a page without a tab" },
])(
  "gives the login from the page to app.html inside $name",
  async ({ answer = false, origins = [PATTERN], tab, ...rest }) => {
    const { api, local, page, sent, session } = start(origins);
    page.login = "login" in rest ? rest.login : LOGIN;
    const message = { type: "take-login", nonce: "frame", search: appSearch(address) };
    expect(await send(api, message, { ...frame, tab })).toEqual([[answer]]);
    // Only the page itself is asked, and not its frames.
    const question = [TAB.id, message, { frameId: 0 }];
    expect(sent).toEqual(tab === TAB && origins.length > 0 ? [question] : []);
    expect([local.size, session.size]).toEqual([0, 0]);
  },
);

test("a page of the judge cannot ask for the login", async () => {
  const { api, page, sent } = start([PATTERN]);
  page.login = LOGIN;
  const message = { type: "take-login", nonce: "frame", search: appSearch(address) };
  expect(await send(api, message, { tab: TAB, url: TAB.url })).toBe("ignored");
  expect(sent).toEqual([]);
});

test("only the inserted frame can take the form, once, for this contest", () => {
  const search = appSearch(address);
  const handover = createHandover(search, LOGIN);
  const message = { type: "take-login", search, nonce: "frame" };
  expect(handover.answer(message)).toBeUndefined();
  handover.identify("frame");
  expect(handover.answer({ ...message, nonce: "other" })).toBeUndefined();
  expect(handover.answer({ ...message, search: "?contest=8" })).toBeUndefined();
  expect(handover.answer(message)).toEqual(LOGIN);
  expect(handover.answer(message)).toBeUndefined();
  const aborted = createHandover(search, LOGIN);
  aborted.identify("frame");
  aborted.discard();
  expect(aborted.answer(message)).toBeUndefined();
});

test.each([true, false])(
  "only the first document can collect credentials (collected: %s)",
  (hasCollected) => {
    const search = appSearch(address);
    const handover = createHandover(search, LOGIN);
    const first = { type: "take-login", search, nonce: "first" };
    const reload = { ...first, nonce: "reload" };
    handover.identify(first.nonce);
    if (hasCollected) {
      handover.answer(first);
    }
    handover.identify(reload.nonce);
    expect(handover.answer(first)).toBeUndefined();
    expect(handover.answer(reload)).toEqual({
      participant: { kind: "login", value: LOGIN.login },
    });
    expect(handover.answer(reload)).toBeUndefined();
  },
);

test("the popup and a top-level app cannot collect credentials", async () => {
  const { api, sent } = start([PATTERN]);
  const message = { type: "take-login", nonce: "frame", search: appSearch(address) };
  expect(await send(api, message, { tab: TAB, frameId: 1 })).toBe("ignored");
  expect(await send(api, message, { ...frame, tab: TAB, frameId: 0 })).toBe("ignored");
  expect(sent).toEqual([]);
});

test("an empty form still requires the nonce of the inserted frame", () => {
  const search = appSearch(address);
  const handover = createHandover(search);
  handover.identify("ours");
  const request = { type: "take-login", nonce: "other", search };
  expect(handover.answer(request)).toBeUndefined();
  expect(handover.answer({ ...request, nonce: "ours" })).toBe(true);
});

test("roles and the exact participant path are checked before embedding", async () => {
  const { api } = start([PATTERN]);
  const embed = { type: "embed", search: appSearch(address) };
  expect(await send(api, embed, { tab: TAB })).toBe("ignored");
  expect(
    await send(api, embed, {
      ...frame,
      tab: { ...TAB, url: TAB.url.replace("/cgi-bin/", "/other/") },
    }),
  ).toEqual([[false]]);
  expect(
    await send(api, { type: "finish-connection", requestId: "stale" }, { ...frame, tab: TAB }),
  ).toBe("ignored");
});

test("a confirmed reload still receives the participant after readiness discards the form", () => {
  const search = appSearch(address);
  const participant = { participant: { kind: "display-name" as const, value: "Bob" } };
  const handover = createHandover(search, participant);
  for (const nonce of ["first", "reload"]) {
    handover.identify(nonce);
    expect(handover.answer({ type: "take-login", search, nonce })).toEqual(participant);
    handover.discard();
  }
});
