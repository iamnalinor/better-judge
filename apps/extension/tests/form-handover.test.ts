// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { offerApp } from "../src/page/judge-tab.ts";
import { readSignInForm } from "../src/page/sign-in-form.ts";

const handover = vi.hoisted(() => vi.fn(() => ({ discard: vi.fn(), identify: vi.fn() })));
vi.mock("../src/page/login-handover.ts", () => ({ createHandover: handover }));
vi.mock("@wxt-dev/browser", () => ({
  browser: {
    runtime: {
      getURL: () => "about:blank",
      sendMessage: vi.fn().mockResolvedValue({ isAutoOpen: false, isBannerHidden: false }),
      onMessage: { addListener: vi.fn(), removeListener: vi.fn() },
    },
    storage: { local: { get: vi.fn().mockResolvedValue({}) } },
  },
}));

const form =
  '<form method="post"><input type="hidden" name="contest_id" value="7"><input name="login" value="student"><input type="password" name="password" value="secret"></form>';
beforeEach(() => {
  document.body.innerHTML = form;
  history.replaceState(null, "", "/new-client?contest_id=7");
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
});
afterEach(() => {
  document.querySelector("better-judge-app")?.remove();
  document.querySelector("better-judge-banner")?.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

test.each([
  "/other/new-client?contest_id=7",
  "/new-client?contest_id=8",
  "/new-client?contest_id=7#/contests/9",
  "/new-client?contest_id=7#/contests/7/PROBLEM/1",
])("a stale banner cannot hand a password to %s", async (url) => {
  const attach = vi.spyOn(Element.prototype, "attachShadow");
  await offerApp({
    instance: { origin: location.origin, entryPath: "/new-client" },
    contestId: "7",
  });
  const root: unknown = attach.mock.results[0]?.value;
  if (!(root instanceof ShadowRoot)) {
    throw new TypeError("Missing banner");
  }
  history.replaceState(null, "", url);
  if (location.search.endsWith("8")) {
    document.body.innerHTML = form.replace('value="7"', 'value="8"');
  }
  const button = root.querySelector("button");
  expect(button).not.toBeNull();
  button?.click();
  expect(handover).not.toHaveBeenCalledWith(expect.anything(), expect.anything());
});

test.each(['<input name="login">', '<input type="password" name="password">'])(
  "refuses ambiguous visible fields %s",
  (extra) => {
    document.body.innerHTML = form.replace("</form>", () => `${extra}</form>`);
    expect(readSignInForm(document)).toBeUndefined();
  },
);

test("refuses two visible forms even if one of them is empty", () => {
  document.body.innerHTML += form.replace("student", "").replace("secret", "");
  expect(readSignInForm(document)).toBeUndefined();
});

test("uses opacity when choosing a visible input", () => {
  document.body.innerHTML = form.replace(
    '<input name="login"',
    '<input name="login" value="decoy" style="opacity:0"><input name="login"',
  );
  const decoy = document.querySelector("input[style]");
  if (decoy === null) {
    throw new Error("Missing input");
  }
  Object.defineProperty(decoy, "checkVisibility", {
    value: (options: CheckVisibilityOptions) => options.opacityProperty !== true,
  });
  expect(readSignInForm(document)?.login).toBe("student");
});

test.each([
  "#/login?next=%2Flogin%3Fnext%3D%252Fcontests%252F7%253FEJSID%253Dmarker",
  "#/contests/7?tab=runs?SID=marker",
  "#/contests/7?password=marker",
])("the frame and tab only receive a public contest URL %#", async (hash) => {
  history.replaceState(null, "", `/new-client?contest_id=7&SID=marker${hash}`);
  const src = vi.spyOn(HTMLIFrameElement.prototype, "src", "set");
  const attach = vi.spyOn(Element.prototype, "attachShadow");
  await offerApp({
    instance: { origin: location.origin, entryPath: "/new-client" },
    contestId: "7",
  });
  const root: unknown = attach.mock.results[0]?.value;
  if (!(root instanceof ShadowRoot)) {
    throw new TypeError("Missing banner");
  }
  root.querySelector("button")?.click();
  expect(src).toHaveBeenCalledExactlyOnceWith(
    `about:blank?server=${location.origin}/new-client&contest=7`,
  );
  expect(location.href).toBe(`${location.origin}/new-client#/contests/7`);
});
