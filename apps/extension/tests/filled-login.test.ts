import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { appSearch } from "../src/domain/app-address.ts";
import { address, PATTERN, send, start, TAB } from "./support/background.ts";
import { EXTENSION_URL } from "./support/fake-browser.ts";
const LOGIN = { login: "student", password: "s3cret" };
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});
test.each([
  { name: "the judge it was opened for", tab: { url: TAB.url }, isAllowed: true },
  { name: "a site that has lost its access", tab: { url: TAB.url }, origins: [] },
  { name: "another site", tab: { url: "https://evil.example/" } },
  { name: "a judge on another port", tab: { url: "https://judge.example:8443/new-client" } },
  { name: "a tab with a hidden address", tab: {} },
  { name: "a page without a tab" },
])("app.html inside $name", async ({ isAllowed = false, origins = [PATTERN], tab }) => {
  const { api } = start(origins);
  expect(await send(api, embed, { tab })).toEqual([[isAllowed]]);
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
    const message = { type: "take-login", search: appSearch(address) };
    expect(await send(api, message, { tab })).toEqual([[answer]]);
    // Only the page itself is asked, and not its frames.
    const question = [TAB.id, { type: "take-login" }, { frameId: 0 }];
    expect(sent).toEqual(tab === TAB && origins.length > 0 ? [question] : []);
    expect([local.size, session.size]).toEqual([0, 0]);
  },
);

test("a page of the judge cannot ask for the login", async () => {
  const { api, page, sent } = start([PATTERN]);
  page.login = LOGIN;
  const message = { type: "take-login", search: appSearch(address) };
  expect(await send(api, message, { tab: TAB, url: TAB.url })).toBe("ignored");
  expect(sent).toEqual([]);
});
