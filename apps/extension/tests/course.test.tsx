// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";

import { createHseAdapter } from "@better-judge/adapters";
import { type AdapterContext, type ContestSession, problemId } from "@better-judge/contract";
import {
  ContestAppProvider,
  createContestApp,
  describeUiError,
  ErrorPanel,
  errorPanelSummary,
} from "@better-judge/ui";
import { reactRouterAdapter } from "@better-judge/ui/react-router";

import type { CoursePages } from "../src/app/create-judge-app.ts";

import { useCourse } from "../src/app/course.ts";

const instance = { origin: "https://judge.example", entryPath: "/new-client" };
const user = { id: "1", login: "hse26942", displayName: "Тестов Альфа" };
const problems = [{ id: problemId("7"), shortName: "7" }];
const catalog = '<a href="/new-client?contest_id=1">Курс</a>';
const group = `<a href="#hw1">ДЗ</a><div id="block_hw1">
<div class="main"><h1>ДЗ</h1>${catalog}<h2>Крайний срок загрузки в систему</h2><p>12 декабря 2026 10:00 MSK</p></div>
<div class="schedule"><table><tr><td class="student">Тестов А.</td><td>7</td><td class="dot"></td></tr></table></div></div>`;

const Screen = ({ course, id }: { course: CoursePages; id: string | undefined }) => {
  const { title, failure } = useCourse(course, id);
  const copy = failure === undefined ? undefined : describeUiError(failure);
  return (
    <>
      <output>{title}</output>
      {copy !== undefined && (
        <ErrorPanel compact summary={errorPanelSummary(copy)} title={copy.title} />
      )}
    </>
  );
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

test("shows a group-only failure immediately and recovers on the list after Retry-After", async () => {
  const input = userEvent.setup();
  const now = vi.spyOn(Date, "now").mockReturnValue(0);
  let status = 503;
  const send = vi.fn<AdapterContext["transport"]["send"]>(({ url }) => {
    const isGroup = url.endsWith("/269/");
    return Promise.resolve({
      url,
      status: isGroup ? status : 200,
      headers: new Headers({ "Retry-After": "600" }),
      bytes: vi.fn(),
      text: () => Promise.resolve(isGroup ? group : catalog),
    });
  });
  const context: AdapterContext = { instance, user, transport: { kind: "fetch", send } };
  const hse = createHseAdapter({ testOrigin: instance.origin, logger: { warn: vi.fn() } });
  const course = { ...hse, stream: hse.stream(context) };
  const app = createContestApp({
    instance,
    provider: { kind: "test", login: vi.fn(), probe: vi.fn(), contestInfo: vi.fn() },
  });
  const session = (id: string) =>
    hse.decorate({ ref: { instance, contestId: id }, user } as ContestSession, context);
  const first = session("1");
  app.setSession(first);
  app.setSession(session("2"));
  const view = (id?: string) => (
    <ContestAppProvider app={app} router={reactRouterAdapter("")}>
      <Screen course={course} id={id} />
    </ContestAppProvider>
  );
  const { rerender } = render(view("1"));
  await screen.findByText("Курс");
  await act(async () => {
    await first.variant?.load(undefined, problems);
  });
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("503");
  await input.click(screen.getByRole("button", { name: "Скопировать ошибку" }));
  expect(await navigator.clipboard.readText()).toMatch(/hse-group/u);
  rerender(view("2"));
  expect(screen.getByRole("alert").textContent).toContain("503");
  rerender(view());
  status = 200;
  now.mockReturnValue(599_999);
  document.dispatchEvent(new Event("visibilitychange"));
  expect(send).toHaveBeenCalledTimes(2);
  now.mockReturnValue(600_000);
  document.dispatchEvent(new Event("visibilitychange"));
  await waitFor(() => {
    expect(screen.queryByRole("alert")).toBeNull();
  });
  expect(send).toHaveBeenCalledTimes(3);
  expect(await first.deadlines?.load()).toHaveLength(1);
  app.dispose();
});
