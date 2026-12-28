// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, expect, test, vi } from "vitest";

import type * as EjudgeProvider from "@better-judge/provider-ejudge";

import {
  type AccountSession,
  type ContestSession,
  problemId,
  type Transport,
} from "@better-judge/contract";
import { ContestAppProvider } from "@better-judge/ui";
import { reactRouterAdapter } from "@better-judge/ui/react-router";
import { ContestsView } from "@better-judge/ui/screens";

import { CourseContext, useCourse } from "../src/app/course.ts";
import { type CoursePages, createJudgeApp } from "../src/app/create-judge-app.ts";

const { send, login } = vi.hoisted(() => ({
  send: vi.fn<Transport["send"]>(),
  login: vi.fn<() => Promise<AccountSession>>(),
}));
vi.mock("@wxt-dev/browser", () => ({
  browser: { runtime: { getURL: vi.fn(), sendMessage: () => Promise.resolve(true) } },
}));
vi.mock("@better-judge/runner", () => ({ createRunner: () => ({ dispose: vi.fn() }) }));
vi.mock("@better-judge/transport-ext", () => ({
  createExtTransport: () => ({ kind: "fetch", send }),
}));
vi.mock("@better-judge/provider-ejudge", async (importOriginal) => ({
  ...(await importOriginal<typeof EjudgeProvider>()),
  createEjudgeProvider: ({ transport }: { transport: Transport }) => ({
    kind: "test",
    login: vi.fn(),
    probe: vi.fn(),
    contestInfo: vi.fn(),
    transport,
    account: { login },
  }),
}));

const instance = { origin: "https://contest.solutions", entryPath: "/new-client" };
const user = { id: "1", login: "hse26942", displayName: "Тестов Альфа" };
const ref = { instance, contestId: "1" };
const contest = { ref, title: "Native", endsAt: Date.UTC(2035, 0, 1) };
const catalog = '<a href="/new-client?contest_id=1">Курс</a>';

const List = ({ course }: { readonly course: CoursePages }) => {
  useCourse(course, undefined);
  return (
    <CourseContext value={course}>
      <ContestsView />
    </CourseContext>
  );
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

const show = async (load: AccountSession["catalog"]["load"]) => {
  const session: ContestSession = {
    ref,
    user,
    protocolDepth: "verdict",
    problem: vi.fn(),
    statement: vi.fn(),
    attachment: vi.fn(),
    run: vi.fn(),
    submit: vi.fn(),
    status: () =>
      Promise.resolve({
        ...contest,
        problems: [{ id: problemId("7"), shortName: "7" }],
        languages: [],
      }),
    runs: () => Promise.resolve([]),
    deadlines: { load: () => Promise.resolve([{ at: contest.endsAt, title: "Срок" }]) },
    logout: vi.fn(),
  };
  login.mockResolvedValue({
    user,
    catalog: { load },
    enter: () => Promise.resolve(session),
    logout: vi.fn(),
  });
  const { app, course, dispose } = createJudgeApp(instance);
  await app.account?.login({ login: user.login, password: "fixture" });
  render(
    <MemoryRouter>
      <ContestAppProvider app={app} router={reactRouterAdapter("")}>
        <List course={course} />
      </ContestAppProvider>
    </MemoryRouter>,
  );
  return dispose;
};

const respond = (status: number, body: string) => {
  send.mockImplementation(({ url }) =>
    Promise.resolve({
      url,
      status,
      headers: new Headers({ "Retry-After": "600" }),
      bytes: vi.fn(),
      text: () => Promise.resolve(body),
    }),
  );
};

test.each([503, 200])(
  "keeps native deadlines without course alerts on an unavailable publication (%i)",
  async (status) => {
    const now = vi.spyOn(Date, "now").mockReturnValue(1000);
    respond(status, "Maintenance");
    const dispose = await show(() => Promise.resolve([contest]));
    await screen.findByRole("link", { name: "Native" });
    await screen.findByText("0 / 1");
    expect(screen.getByTitle("Дедлайн")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Почему дедлайн/u })).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    respond(200, catalog);
    now.mockReturnValue(status === 503 ? 600_999 : 60_999);
    document.dispatchEvent(new Event("visibilitychange"));
    expect(send).toHaveBeenCalledTimes(2);
    now.mockReturnValue(601_000);
    document.dispatchEvent(new Event("visibilitychange"));
    await screen.findByRole("link", { name: "Курс" });
    await screen.findByTitle("Дедлайн");
    respond(503, "Maintenance");
    now.mockReturnValue(4_201_000);
    document.dispatchEvent(new Event("visibilitychange"));
    await screen.findByRole("link", { name: "Native" });
    await screen.findByTitle("Дедлайн");
    expect(screen.queryByRole("button", { name: /Почему дедлайн/u })).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    dispose();
  },
);

test("keeps the retry panel if eJudge itself did not return a list", async () => {
  respond(503, "Maintenance");
  const dispose = await show(() => Promise.reject(new Error("Native unavailable")));
  await screen.findByRole("button", { name: "Повторить" });
  expect(screen.queryByRole("link", { name: "Native" })).toBeNull();
  dispose();
});
