import { type JSX, StrictMode } from "react";

import { onlineManager } from "@tanstack/react-query";
import { act, render } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { vi } from "vitest";

import {
  type ContestSession,
  languageId,
  type ProblemDetails,
  problemId,
  type Runner,
} from "@better-judge/contract";
import { ContestAppProvider, createContestApp } from "@better-judge/ui";
import { reactRouterAdapter } from "@better-judge/ui/react-router";
import { ProblemWorkspace, type ProblemWorkspaceProps } from "@better-judge/ui/screens";

import { buildDraftKey } from "../../src/screens/workspace/drafts.ts";
import {
  createMockProvider,
  createMockSession,
  TEST_CONTEST_REF,
  TEST_INSTANCE,
  TEST_USER,
} from "./mock-provider.ts";

export const CODE = "int main(void) { return 0; }";
const SETTLE_STEPS = 8;

export const problem: ProblemDetails = {
  id: problemId("1"),
  shortName: "A",
  title: "A+B",
  viewable: true,
  submittable: true,
  limits: {},
  languages: [languageId("1")],
};

export const prepareDraft = (): void => {
  vi.useFakeTimers();
  localStorage.setItem(
    buildDraftKey(TEST_CONTEST_REF, problem.id, TEST_USER.id),
    JSON.stringify({ code: CODE, languageId: "1" }),
  );
};

export const clearDraft = (): void => {
  onlineManager.setOnline(true);
  vi.useRealTimers();
  localStorage.clear();
};

export const advance = async (ms: number): Promise<void> => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
};

/**
Lets requests resolve and the screen show their answers. A zero-delay timer scheduled while the
fake clock is ticking is queued one millisecond ahead, so each step moves the clock by one.
*/
export const settle = async (): Promise<void> => {
  for (let step = 0; step < SETTLE_STEPS; step += 1) {
    await advance(1);
  }
};

const adapter = reactRouterAdapter("/ejudge");

const LocationLine = (): JSX.Element => {
  const location = adapter.useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
};

const secondProblem = { ...problem, id: problemId("2"), shortName: "B", title: "Sum" };
export const contestWithDraft = async (
  submit: ContestSession["submit"],
  runs: ContestSession["runs"],
) => {
  const base = createMockSession();
  const baseStatus = await base.status();
  return {
    ...base,
    problem: (id: ProblemDetails["id"]) =>
      Promise.resolve(id === problem.id ? problem : secondProblem),
    runs,
    status: () =>
      Promise.resolve({
        ...baseStatus,
        problems: [problem, secondProblem],
      }),
    submit,
  };
};

export const mountWorkspace = (
  session: ContestSession,
  options?: {
    readonly renderEditor?: ProblemWorkspaceProps["renderEditor"];
    readonly runner?: Runner;
    readonly strict?: boolean;
  },
) => {
  const app = createContestApp({
    provider: createMockProvider({ login: () => Promise.resolve({ ...session }) }),
    instance: TEST_INSTANCE,
    ...(options?.runner !== undefined && { runner: options.runner }),
  });
  app.setSession(session);
  const tree = (
    <ContestAppProvider app={app} router={adapter}>
      <MemoryRouter initialEntries={["/ejudge/contests/2401/problem/1"]}>
        <LocationLine />
        <ProblemWorkspace
          {...(options?.renderEditor !== undefined && { renderEditor: options.renderEditor })}
        />
      </MemoryRouter>
    </ContestAppProvider>
  );
  const view = render(options?.strict === true ? <StrictMode>{tree}</StrictMode> : tree);
  return { ...view, app };
};

export const trackStatementScroll = () => {
  const pane = document.querySelector("[data-bj-statement]");
  if (pane === null) {
    throw new Error("Missing statement pane");
  }
  const scroll = vi.fn();
  Object.defineProperty(pane, "scrollIntoView", { value: scroll });
  return scroll;
};
