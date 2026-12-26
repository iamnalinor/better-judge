import { describe, expect, test, vi } from "vitest";

import { parseAppMessage, parsePageMessage } from "../src/domain/frame-messages.ts";
import { chooseView, clearRoute, forgetStay, rememberStay, writeRoute } from "../src/page/view.ts";

const createMemory = () => {
  const items = new Map<string, string>();
  return {
    getItem: (key: string) => items.get(key) ?? null,
    removeItem: (key: string) => {
      items.delete(key);
    },
    setItem: (key: string, value: string) => {
      items.set(key, value);
    },
  };
};
const createHistory = () => {
  const history = {
    state: undefined as unknown,
    pushState: vi.fn<History["pushState"]>((state: unknown) => {
      history.state = state;
    }),
    replaceState: vi.fn<History["replaceState"]>((state: unknown) => {
      history.state = state;
    }),
  };
  return history;
};
const deny = () => {
  throw new Error("denied");
};
const SIGN_IN = "https://judge.example/cgi-bin/new-client?contest_id=7";

describe("choice between the site and Better Judge", () => {
  test.each([
    [SIGN_IN, "sign-in"],
    [`${SIGN_IN}#/contests/7`, "sign-in"],
    [`${SIGN_IN}#rules`, "site"],
    [`${SIGN_IN}#better-judge-return`, "site"],
    [`${SIGN_IN}&SID=0123`, "site"],
    ["https://judge.example/cgi-bin/new-client", "site"],
    ["https://judge.example/cgi-bin/new-client/S0123?contest_id=7", "site"],
    ["https://judge.example/news?contest_id=7", "site"],
  ])("%s", (href, view) => {
    expect(chooseView({ history: createHistory(), href, memory: createMemory() })).toBe(view);
  });

  test("an entry that has shown Better Judge shows it again until the user returns", () => {
    const history = createHistory();
    const memory = createMemory();
    const href = "https://judge.example/cgi-bin/new-client?SID=0123";
    writeRoute(history, "#/contests/7", false);
    expect(chooseView({ history, href, memory })).toBe("app");
    clearRoute(history, { pathname: "/cgi-bin/new-client", search: "?SID=0123" });
    rememberStay(memory);
    expect(history.replaceState).toHaveBeenLastCalledWith(null, "", "/cgi-bin/new-client?SID=0123");
    expect(chooseView({ history, href, memory })).toBe("site");
  });

  test("whoever signs in on the site stays there until they ask for Better Judge", () => {
    const history = createHistory();
    const memory = createMemory();
    chooseView({ history, href: "https://judge.example/cgi-bin/new-client?SID=0123", memory });
    expect(chooseView({ history, href: SIGN_IN, memory })).toBe("site");
    forgetStay(memory);
    expect(chooseView({ history, href: SIGN_IN, memory })).toBe("sign-in");
  });

  test("works when the page may not use its storage", () => {
    const memory = { getItem: deny, removeItem: deny, setItem: deny };
    rememberStay(memory);
    forgetStay(memory);
    expect(chooseView({ history: createHistory(), href: SIGN_IN, memory })).toBe("sign-in");
  });
});

describe("messages between the page and the frame", () => {
  test.each([
    { type: "better-judge:ready" },
    { type: "better-judge:return" },
    { type: "better-judge:look", icon: "data:,", title: "A" },
    { type: "better-judge:route", isNew: true, route: "#/contests/7" },
  ])("accepts $type", (message) => {
    expect(parseAppMessage(message)).toEqual(message);
  });

  test.each([
    null,
    "better-judge:ready",
    { type: "other" },
    { type: "better-judge:look", title: "A" },
    { type: "better-judge:route", route: "https://evil.example/" },
    { type: "better-judge:route", route: "#//evil.example" },
    { type: "better-judge:go", route: "/contests/7" },
  ])("refuses %j", (message) => {
    expect(parseAppMessage(message)).toBeUndefined();
    expect(parsePageMessage(message)).toBeUndefined();
  });

  test("passes a route to the app", () => {
    const message = { type: "better-judge:go", route: "#/contests/7" };
    expect(parsePageMessage(message)).toEqual(message);
  });
});
