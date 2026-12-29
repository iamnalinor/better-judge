import { describe, expect, test, vi } from "vitest";

import { routeContestId, visibleRoute } from "../src/domain/app-route.ts";
import { parseAppMessage, parsePageMessage } from "../src/domain/frame-messages.ts";
import {
  chooseView,
  forgetStay,
  noteSiteVisit,
  rememberStay,
  writeRoute,
} from "../src/page/view.ts";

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
    [SIGN_IN.replace("https:", "http:"), "site"],
    [`${SIGN_IN}#/contests/7`, "sign-in"],
    [`${SIGN_IN}#rules`, "site"],
    [`${SIGN_IN}#better-judge-return`, "site"],
    [`${SIGN_IN}&SID=0123`, "site"],
    ["https://judge.example/cgi-bin/new-client", "site"],
    ["https://judge.example/cgi-bin/new-client#/contests/7", "sign-in"],
    ["https://judge.example/cgi-bin/new-client?SID=0123#/contests/7", "site"],
    ["https://judge.example/news#/contests/7", "site"],
    ["https://judge.example/cgi-bin/new-client/S0123?contest_id=7", "site"],
    ["https://judge.example/news?contest_id=7", "site"],
  ])("%s", (href, view) => {
    expect(chooseView({ history: createHistory(), href, memory: createMemory() })).toBe(view);
  });

  test("an entry that has shown Better Judge shows it again until the user returns", () => {
    const history = createHistory();
    const memory = createMemory();
    const href = "https://judge.example/cgi-bin/new-client?SID=0123";
    writeRoute(history, "/cgi-bin/new-client#/contests/7", { opening: "test" });
    expect(chooseView({ history, href, memory })).toBe("app");

    rememberStay(memory);

    expect(chooseView({ history, href, memory })).toBe("site");
  });

  test("whoever signs in on the site stays there until they ask for Better Judge", () => {
    const history = createHistory();
    const memory = createMemory();
    noteSiteVisit(new URL("https://judge.example/news?SID=0123"), memory);
    expect(chooseView({ history, href: SIGN_IN, memory })).toBe("sign-in");
    noteSiteVisit(new URL("https://judge.example/cgi-bin/new-client?SID=0123"), memory);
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

describe("route in the address", () => {
  test.each([
    ["#/login?next=%2Fcontests%2F7%2Fstandings", "#/contests/7/standings"],
    ["#/login?next=%2F%2Fevil.example", "#/"],
    ["#/contests/7/problem/A.1", "#/contests/7/problem/A.1"],
    ["#/contests/7/problem/..", "#/"],
    ["#/contests/7/problem/.", "#/"],
    ["#/login", "#/login"],
    ["#/login?next=/contests/7/problem/1?tab=runs", "#/contests/7/problem/1?tab=runs"],
    ["#/login?next=/contests/7?SID=marker", "#/"],
    ["#/login?next=%2Fcontests%2F7%3FSID%3Dmarker", "#/"],
    ["#/contests/7/runs?tab=1", "#/contests/7/runs?tab=1"],
    ["#/contests/7/questions", "#/contests/7/questions"],
    ["#/contests/7/questions/1", "#/"],
    ["#/login?next=/contests/7/questions", "#/contests/7/questions"],
  ])("%s is shown as %s", (route, shown) => {
    expect(visibleRoute(route)).toBe(shown);
  });

  test.each([
    ["#/contests/7", "7"],
    ["#/contests/7/problem/1", "7"],
    ["#/contests/7?next=1", undefined],
    ["#/contests/7a", undefined],
    ["#/contests/0", undefined],
    ["#/", undefined],
    ["#contests/7", undefined],
  ])("%s belongs to contest %s", (route, contestId) => {
    expect(routeContestId(route)).toBe(contestId);
  });
});

describe("messages between the page and the frame", () => {
  test.each([
    { type: "better-judge:ready" },
    { type: "better-judge:failed" },
    { type: "better-judge:look", lang: "en", icon: "data:,", title: "A" },
    { type: "better-judge:route", isNew: true, route: "#/contests/7" },
  ])("accepts $type", (message) => {
    expect(parseAppMessage(message)).toEqual(message);
  });

  test.each([
    null,
    "better-judge:ready",
    { type: "other" },
    { type: "better-judge:return" },
    { type: "better-judge:look", lang: "en", title: "A" },
    { type: "better-judge:route", route: "https://evil.example/" },
    { type: "better-judge:route", route: "#//evil.example" },
    { type: "better-judge:go", route: "/contests/7" },
    { type: "better-judge:route", route: "#/contests/7?SID=marker" },
    { type: "better-judge:go", route: "#/login?next=%2Fcontests%2F7%3FEJSID%3Dmarker" },
  ])("refuses %j", (message) => {
    expect(parseAppMessage(message)).toBeUndefined();
    expect(parsePageMessage(message)).toBeUndefined();
  });

  test("passes a route to the app", () => {
    const message = { type: "better-judge:go", route: "#/contests/7" };
    expect(parsePageMessage(message)).toEqual(message);
  });
});

test.each([
  "#/contests/7?tab=?&SID=marker",
  "#/contests/7?tab=runs?SID=marker",
  "#/login?next=%2Flogin%3Fnext%3D%252Fcontests%252F7%253FEJSID%253Dmarker",
  "#/contests/7#SID=marker",
  "#/login?next=/contests/7&next=/contests/8",
  "#/login?contestId=7&next=/contests/9",
  "#/contests/7/problem/SID%3Dmarker",
])("rejects ambiguous routes in both directions %#", (route) => {
  const isRejected =
    parsePageMessage({ type: "better-judge:go", route }) === undefined &&
    parseAppMessage({ type: "better-judge:route", route }) === undefined &&
    visibleRoute(route) === "#/";
  expect(isRejected).toBe(true);
});

test("reads routes where Firefox hides the iterator of parameter names", () => {
  const keys = vi.spyOn(URLSearchParams.prototype, "keys").mockImplementation(() => {
    throw new TypeError("keys() is not iterable");
  });
  try {
    expect(visibleRoute("#/contests/7?tab=subs")).toBe("#/contests/7?tab=subs");
    expect(visibleRoute("#/contests/7?SID=demo")).toBe("#/");
  } finally {
    keys.mockRestore();
  }
});

test.each(["new-register", "new-register.cgi"])(
  "only reloads an owned registration route on %s",
  (path) => {
    const history = createHistory();
    const memory = createMemory();
    const href = `https://judge.example/${path}#/contests/7`;
    expect(chooseView({ history, href, memory })).toBe("site");
    writeRoute(history, href, { opening: "test" });
    expect(chooseView({ history, href, memory })).toBe("app");
    expect(chooseView({ history, href: href.replace(path, "new-judge"), memory })).toBe("site");
  },
);
