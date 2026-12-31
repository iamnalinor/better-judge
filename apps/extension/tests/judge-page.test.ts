// @vitest-environment jsdom
import { beforeEach, describe, expect, test, vi } from "vitest";

import { showBanner } from "../src/page/banner.ts";
import { readAppPage, readJudgePage, readJuryPage } from "../src/page/judge-page.ts";
import { readSignInForm } from "../src/page/sign-in-form.ts";

const CLIENT = "https://judge.example/cgi-bin/new-client";
const instance = { origin: "https://judge.example", entryPath: "/cgi-bin/new-client" };

const createPage = (title: string, body: string) => {
  const page = document.implementation.createHTMLDocument(title);
  page.body.innerHTML = body;
  return page;
};
const at = (left: number, top: number) => new DOMRect(left, top, 200, 50);
const signIn = (name: string) =>
  createPage(
    `User login page [${name}]`,
    `<form method="POST"><input type="hidden" name="contest_id" value="4">
      <input name="login"><input type="password" name="password"></form>`,
  );
const signedIn = (name: string) =>
  createPage(
    `student [${name}]: Contest status`,
    `<link rel="stylesheet" href="/style/unpriv3.css"><a href="${CLIENT}?SID=0123&amp;action=137">Info</a>`,
  );

const memory = sessionStorage;
beforeEach(() => {
  memory.clear();
});

describe("judge page", () => {
  test("a denied storage getter still lets the popup read the sign-in form", async () => {
    const getter = vi.spyOn(globalThis, "sessionStorage", "get").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    });
    try {
      vi.resetModules();
      const { tabMemory } = await import("../src/page/tab-memory.ts");
      expect(readJudgePage(signIn("Graphs"), CLIENT, tabMemory)?.address.contestId).toBe("4");
      expect(getter).toHaveBeenCalled();
    } finally {
      getter.mockRestore();
    }
  });
  test("reads the contest from the sign-in page", () => {
    expect(readJudgePage(signIn("Graphs"), CLIENT, memory)).toEqual({
      address: { instance, contestId: "4" },
      name: "Graphs",
    });
  });

  test("only an owned route overrides the contest of a live form", () => {
    const url = `${CLIENT}#/contests/9/standings`;
    const routed = { address: { instance, contestId: "9" }, name: "" };
    expect(readJudgePage(signIn("Graphs"), url, memory)?.address.contestId).toBe("4");
    expect(readAppPage(signIn("Graphs"), url, memory)).toEqual(routed);
    expect(readJudgePage(createPage("Error: Invalid contest", ""), url, memory)).toEqual(routed);
  });

  test("maps the registration program to the participant one", () => {
    const url = "https://judge.example/cgi-bin/new-register.cgi?contest_id=4";
    expect(readJudgePage(signIn("Graphs"), url, memory)).toEqual({
      address: {
        instance: { ...instance, entryPath: "/cgi-bin/new-client.cgi" },
        contestId: "4",
      },
      name: "Graphs",
    });
  });

  test("reads the name of the page that Better Judge covers", () => {
    const page = signedIn("Graphs");
    readJudgePage(signIn("Graphs"), CLIENT, memory);
    const cover = page.createElement("better-judge-app");
    cover.dataset["title"] = page.title;
    page.body.append(cover);
    page.title = "A. Paths [hard] · Better Judge";
    expect(readJudgePage(page, `${CLIENT}?SID=0123`, memory)).toEqual({
      address: { instance, contestId: "4" },
      name: "Graphs",
    });
  });

  test("remembers the contest after sign-in while its name stays the same", () => {
    readJudgePage(signIn("Graphs [2]"), CLIENT, memory);
    const url = `${CLIENT}?SID=0123&action=2`;
    expect(readJudgePage(signedIn("Graphs [2]"), url, memory)?.address.contestId).toBe("4");
    expect(readJudgePage(signedIn("Strings"), url, memory)?.address).toEqual({ instance });
    expect(memory.getItem("better-judge:contest")).not.toContain("0123");
  });

  test.each([
    ["foreign route", `${CLIENT}#/settings`, createPage("CRM", "")],
    ["CRM field", CLIENT, createPage("CRM [Client]", '<input name="contest_id" value="4">')],
    ["one link", CLIENT, createPage("CRM", `<a href="${CLIENT}?SID=123&action=4">Info</a>`)],
    [
      "separate forms",
      CLIENT,
      createPage(
        "CRM",
        '<form method="post"><input type="hidden" name="contest_id" value="4"></form><form method="post"><input name="login"><input type="password" name="password"></form>',
      ),
    ],
    ["conflicting query", `${CLIENT}?contest_id=4&contest_id=5`, signIn("Graphs")],
    ["conflicting field", `${CLIENT}?contest_id=5`, signIn("Graphs")],
    ["invalid number", `${CLIENT}?contest_id=0`, signIn("Graphs")],
    ["another path", "https://judge.example/news", signIn("Graphs")],
    ["another program", "https://judge.example/cgi-bin/new-master", signIn("Graphs")],
    ["another site on the same path", CLIENT, createPage("New client [CRM]", "<p>Hello</p>")],
  ])("ignores %s", (_name, url, page) => {
    expect(readJudgePage(page, url, memory)).toBeUndefined();
    expect(memory).toHaveLength(0);
  });

  test("damaged memory does not break recognition", () => {
    memory.setItem("better-judge:contest", "{");
    expect(readJudgePage(signedIn("Graphs"), CLIENT, memory)?.address).toEqual({ instance });
  });
});

describe("jury page", () => {
  const JURY = "https://judge.example/cgi-bin/new-master";
  const juryPage = createPage(
    "Administrator [?, 4]: Login page",
    `<form method="post"><input type="text" name="contest_id" value="4">
      <input name="login"><input type="password" name="password"></form>`,
  );
  test("leads to the participant page of the same contest", () => {
    expect(readJuryPage(juryPage, JURY)).toBe(`${CLIENT}?contest_id=4`);
    expect(readJudgePage(juryPage, JURY, memory)).toBeUndefined();
  });

  test("does not copy the session", () => {
    const page = createPage("admin", `<a href="${JURY}?SID=0123&amp;action=2">Main</a>`);
    expect(readJuryPage(page, `${JURY}.cgi?SID=0123&action=2`)).toBe(`${CLIENT}.cgi`);
  });

  test("ignores other sites on the same path", () => {
    expect(readJuryPage(createPage("CRM", "<p>Hello</p>"), JURY)).toBeUndefined();
    expect(
      readJuryPage(createPage("CRM", '<input name="contest_id" value="4">'), JURY),
    ).toBeUndefined();
    const foreign = createPage(
      "CRM",
      '<a href="https://other.example/new-judge?SID=1&amp;action=2">Admin</a>',
    );
    expect(readJuryPage(foreign, JURY)).toBeUndefined();
    expect(readJuryPage(juryPage, CLIENT)).toBeUndefined();
    expect(readJuryPage(juryPage, `${JURY}?contest_id=5`)).toBeUndefined();
  });
});

describe("banner", () => {
  test("keeps its content in a closed shadow root and appears once", () => {
    const page = signIn("Graphs");
    const onOpen = vi.fn<() => void>();
    showBanner(page, memory, { onOpen, locale: "ru" });
    showBanner(page, memory, { onOpen, locale: "ru" });
    const banners = page.querySelectorAll("better-judge-banner");
    expect(banners).toHaveLength(1);
    expect(banners[0]?.shadowRoot).toBeNull();
    expect(page.body.textContent).not.toContain("Better Judge");
  });

  test("moves away from the sign-in form", () => {
    const page = createPage("Login [Graphs]", '<form><input type="password"></form>');
    const form = page.querySelector("form");
    const spies = [
      vi.spyOn(form ?? page.body, "getBoundingClientRect").mockReturnValue(at(150, 700)),
      vi
        .spyOn(HTMLElement.prototype, "getBoundingClientRect")
        .mockReturnValueOnce(at(200, 720))
        .mockReturnValueOnce(at(16, 720))
        .mockReturnValue(at(200, 16)),
    ];
    showBanner(page, memory, { onOpen: () => undefined, locale: "ru" });
    const style = page.querySelector<HTMLElement>("better-judge-banner")?.style;
    expect([style?.position, style?.top, style?.right]).toEqual(["fixed", "16px", "16px"]);
    for (const spy of spies) {
      spy.mockRestore();
    }
  });

  test("stays hidden after it was closed in this tab", () => {
    const page = signIn("Graphs");
    memory.setItem("better-judge:banner-closed", "1");
    showBanner(page, memory, { onOpen: () => undefined, locale: "ru" });
    expect(page.querySelector("better-judge-banner")).toBeNull();
  });
});

test("scroll and late layout remeasure only the live banner", async () => {
  const frame = vi.spyOn(globalThis, "requestAnimationFrame");
  const form = document.createElement("form");
  form.innerHTML = '<input type="password">';
  document.body.append(form);
  const measure = vi.spyOn(form, "getBoundingClientRect").mockReturnValue(at(150, 700));
  const banner = showBanner(document, memory, { onOpen: () => undefined, locale: "ru" });
  try {
    await Promise.resolve();
    const host = document.querySelector<HTMLElement>("better-judge-banner");
    if (host === null) {
      throw new Error("Missing banner");
    }
    const measureBanner = vi
      .spyOn(host, "getBoundingClientRect")
      .mockReturnValueOnce(at(200, 720))
      .mockReturnValueOnce(at(16, 720))
      .mockReturnValue(at(200, 16));
    measure.mockClear();
    globalThis.dispatchEvent(new Event("scroll"));
    globalThis.dispatchEvent(new Event("resize"));
    await new Promise<void>((resolve) => {
      globalThis.requestAnimationFrame(() => {
        resolve();
      });
    });
    expect(measure).toHaveBeenCalledOnce();
    expect(measureBanner).toHaveBeenCalledTimes(3);
    expect(host.style.top).toBe("16px");
    banner?.remove();
    frame.mockClear();
    globalThis.dispatchEvent(new Event("scroll"));
    expect(frame).not.toHaveBeenCalled();
  } finally {
    banner?.remove();
    form.remove();
    frame.mockRestore();
  }
});

const field = (type: string, name: string, value: string) =>
  `<input type="${type}" name="${name}" value="${value}">`;

describe("sign-in form", () => {
  const form = (login: string, password: string) =>
    `<form method="post">${field("hidden", "contest_id", "7")}${field("text", "login", login)}${field("password", "password", password)}</form>`;

  test("ignores a hidden decoy in the live document", () => {
    document.body.innerHTML = `<div hidden>${form("other", "x")}</div>${form("student", "s3cret")}`;
    try {
      expect(readSignInForm(document)).toEqual({ login: "student", password: "s3cret" });
    } finally {
      document.body.replaceChildren();
    }
  });

  test.each([
    { name: "a filled form", body: form("student", " s3cret "), password: " s3cret " },
    { name: "a form with the login only", body: form("student", ""), password: "" },
    {
      name: "only visible inputs of the contest form",
      body: `<form><input name="login"><input type="password" name="password"></form>${form(
        "student",
        "s3cret",
      ).replace(
        '<input type="text"',
        '<input type="hidden" name="login" value="x"><input type="text"',
      )}`,
      password: "s3cret",
    },
  ])("reads $name", ({ body, password }) => {
    expect(readSignInForm(createPage("", body))).toEqual({ login: "student", password });
  });

  test.each([
    { name: "ambiguous forms", body: form("student", "s3cret") + form("other", "x") },
    { name: "an empty form", body: form("", "") },
    { name: "a page without a form", body: "" },
    {
      name: "the form for a new password",
      body: `<form>${field("password", "oldpasswd", "s3cret")}${field("password", "newpasswd1", "x")}</form>`,
    },
    {
      name: "fields of different forms",
      body: `<form>${field("text", "login", "student")}</form><form>${field("password", "password", "x")}</form>`,
    },
  ])("takes nothing from $name", ({ body }) => {
    expect(readSignInForm(createPage("", body))).toBeUndefined();
  });
});

test.each(["SID=marker", "EJSID=marker", "https://judge.test/?sid=marker", "password=marker"])(
  "keeps sensitive titles out of tab memory %#",
  (name) => {
    expect(readJudgePage(signIn(name), CLIENT, memory)?.name).toBe("");
    expect(memory).toHaveLength(0);
  },
);

test("a route alone cannot turn an unrelated page into a judge or cache its title", () => {
  const page = createPage("CRM [Contact]", "");
  expect(readJudgePage(page, `${CLIENT}#/`, memory)).toBeUndefined();
  expect(readJudgePage(page, `${CLIENT}?contest_id=7#/contests/7`, memory)).toBeUndefined();
  expect(memory).toHaveLength(0);
});

test("multi-contest links under the same SID do not reject the page, while one unambiguous link recovers the contest", () => {
  const multi = createPage(
    "student [Contests]: Main",
    `<link rel="stylesheet" href="/style/unpriv3.css">
      <a href="${CLIENT}?SID=0123&amp;action=137&amp;contest_id=4">Contest 4</a>
      <a href="${CLIENT}?SID=0123&amp;action=137&amp;contest_id=9">Contest 9</a>`,
  );
  expect(readJudgePage(multi, `${CLIENT}?SID=0123`, memory)).toEqual({
    address: { instance },
    name: "Contests",
  });

  const single = createPage(
    "student [Графы]: Статус",
    `<link rel="stylesheet" href="/style/unpriv3.css">
      <a href="${CLIENT}?SID=0123&amp;action=137&amp;contest_id=12">Info</a>`,
  );
  expect(readJudgePage(single, `${CLIENT}?SID=0123`, memory)).toEqual({
    address: { instance, contestId: "12" },
    name: "Графы",
  });
});

test("keeps a confirmed remembered contest over stray links and ignores non-navigation links", () => {
  readJudgePage(signIn("Graphs"), CLIENT, memory);
  const withForeignLink = createPage(
    "student [Graphs]: Contest status",
    `<link rel="stylesheet" href="/style/unpriv3.css">
      <a href="${CLIENT}?SID=0123&amp;action=137&amp;contest_id=9">Other</a>`,
  );
  expect(readJudgePage(withForeignLink, `${CLIENT}?SID=0123`, memory)?.address.contestId).toBe("4");
  expect(readJudgePage(signedIn("Graphs"), `${CLIENT}?SID=0123`, memory)?.address.contestId).toBe(
    "4",
  );

  memory.clear();
  const statementLink = createPage(
    "student [Графы]: Задача A",
    `<link rel="stylesheet" href="/style/unpriv3.css">
      <div class="prob_statement"><a href="${CLIENT}?SID=0123&amp;action=137&amp;contest_id=9">Ref</a></div>
      <a href="${CLIENT}?SID=0123&amp;contest_id=9">Jump</a>`,
  );
  expect(readJudgePage(statementLink, `${CLIENT}?SID=0123`, memory)).toEqual({
    address: { instance },
    name: "Графы",
  });
});

test("recognizes Russian invalid-tournament shared links and ignores empty cached contest names", () => {
  const shared = createPage("Ошибка: Неверный турнир", "<p>Неверный номер турнира</p>");
  expect(readJudgePage(shared, `${CLIENT}#/contests/15`, memory)).toEqual({
    address: { instance, contestId: "15" },
    name: "",
  });

  memory.setItem(
    "better-judge:contest",
    JSON.stringify({ contestId: "99", entry: CLIENT, name: "" }),
  );
  expect(readJudgePage(signedIn("Other"), `${CLIENT}?SID=0123`, memory)).toEqual({
    address: { instance },
    name: "Other",
  });
});

test("translating the banner updates its lang and copy without touching host document lang", () => {
  const page = signIn("Graphs");
  page.documentElement.lang = "de";
  const attach = vi.spyOn(Element.prototype, "attachShadow");
  const banner = showBanner(page, memory, { onOpen: () => undefined, locale: "ru" });
  const root: unknown = attach.mock.results.at(-1)?.value;
  expect(root).toBeInstanceOf(ShadowRoot);
  if (!(root instanceof ShadowRoot)) {
    throw new TypeError("Missing banner shadow root");
  }
  const host = page.querySelector<HTMLElement>("better-judge-banner");
  expect(host?.lang).toBe("ru");
  expect(root.textContent).toContain("Открыть в Better Judge");
  banner?.translate("en");
  expect(host?.lang).toBe("en");
  expect(root.textContent).toContain("Open in Better Judge");
  expect(page.documentElement.lang).toBe("de");
  banner?.remove();
  attach.mockRestore();
});
