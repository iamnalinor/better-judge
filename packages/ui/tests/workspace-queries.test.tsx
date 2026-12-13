import type { ReactNode } from "react";

import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import {
  languageId,
  problemId,
  providerError,
  type RunDetails,
  runId,
} from "@better-judge/contract";
import { ContestAppProvider, createContestApp } from "@better-judge/ui";
import { ProblemWorkspace, type WorkspaceLocalRunSlotProps } from "@better-judge/ui/screens";

import { sanitizeNextPath } from "../src/screens/parts/route-params.ts";
import { useRunQuery } from "../src/screens/parts/session-queries.ts";
import {
  createMockProvider,
  createMockRouter,
  createMockSession,
  TEST_CONTEST_REF,
  TEST_INSTANCE,
} from "./support/mock-provider.ts";

const problem = problemId("1");
const lang = languageId("1");
const id = runId("1");
const appFixture = () =>
  createContestApp({ provider: createMockProvider(), instance: TEST_INSTANCE });

describe("post-login target", () => {
  it.each([
    "/ejudge/../outside",
    "/ejudge/%2e%2E/outside",
    "/ejudge/a/../../outside",
    "/ejudge-other/1",
    "/ejudge\\..\\outside",
    "//other.invalid/ejudge",
    "/\t/other.invalid/ejudge",
    "https://other.invalid/ejudge",
  ])("rejects %s outside the configured mount", (target) => {
    expect(sanitizeNextPath(target, "/ejudge/")).toBeNull();
  });

  it("preserves query and fragment of a canonicalized in-app path", () => {
    expect(sanitizeNextPath("/ejudge/a/../1?tab=runs#test", "/ejudge/")).toBe(
      "/ejudge/1?tab=runs#test",
    );
    expect(sanitizeNextPath("/ejudge?tab=runs", "/ejudge")).toBe("/ejudge?tab=runs");
    expect(sanitizeNextPath("/1?tab=runs", "")).toBe("/1?tab=runs");
  });
});

describe("submission queries", () => {
  it("polls independently across CGI entry paths on the same origin", async () => {
    const app = appFixture();
    const first = createMockSession();
    const ref = {
      ...first.ref,
      instance: { ...first.ref.instance, entryPath: "/cgi-bin/team-client" },
    };
    const pending = { ...(await first.run(id)), verdict: { kind: "RUN" } } satisfies RunDetails;
    const runFirst = vi.fn().mockResolvedValue(pending);
    const runSecond = vi.fn().mockResolvedValue(pending);
    app.setSession({ ...first, run: runFirst });
    app.setSession({ ...createMockSession({ ref }), run: runSecond });
    const router = createMockRouter();
    const { unmount } = renderHook(
      () => {
        useRunQuery(first.ref, id, { initialVerdict: pending.verdict });
        useRunQuery(ref, id, { initialVerdict: pending.verdict });
      },
      {
        wrapper: ({ children }: { readonly children: ReactNode }) => (
          <ContestAppProvider app={app} router={router}>
            {children}
          </ContestAppProvider>
        ),
      },
    );
    await waitFor(
      () => {
        expect(runFirst).toHaveBeenCalledTimes(2);
        expect(runSecond).toHaveBeenCalledTimes(2);
      },
      { timeout: 2900 },
    );
    unmount();
    app.dispose();
  });

  it("shows loading, failure with retry, then empty only after the list succeeds", async () => {
    const app = appFixture();
    const session = createMockSession();
    const status = await session.status();
    const pending = Promise.withResolvers<undefined>();
    const runs = vi.fn<typeof session.runs>().mockImplementation(async (filter) => {
      if (filter.problemId === undefined) {
        return [];
      }
      await pending.promise;
      throw providerError({ kind: "forbidden", retryable: false }, null);
    });
    app.setSession({
      ...session,
      runs,
      status: () =>
        Promise.resolve({
          ...status,
          problems: [{ id: problem, shortName: "A", viewable: true, submittable: true }],
        }),
    });
    const mock = createMockRouter();
    const router = { ...mock, useLocation: () => ({ ...mock.useLocation(), search: "?tab=runs" }) };
    render(
      <ContestAppProvider app={app} router={router}>
        <ProblemWorkspace contestId={TEST_CONTEST_REF.contestId} problemId="1" />
      </ContestAppProvider>,
    );
    expect(await screen.findByRole("status", { name: "Загрузка посылок" })).toBeVisible();
    expect(screen.queryByText("Загружаем посылки…")).toBeNull();
    expect(screen.queryByText("Посылок пока нет")).toBeNull();
    act(() => {
      pending.resolve(undefined);
    });
    expect(await screen.findByRole("alert")).toBeVisible();
    expect(screen.queryByRole("status", { name: "Загрузка посылок" })).toBeNull();
    expect(screen.queryByText("Посылок пока нет")).toBeNull();
    runs.mockResolvedValue([]);
    await userEvent.click(screen.getByRole("button", { name: "Повторить" }));
    expect(await screen.findByText("Посылок пока нет")).toBeVisible();
    app.dispose();
  });

  it("passes only this contest's selected-language options to the local run slot", async () => {
    const app = appFixture();
    const session = createMockSession();
    const status = await session.status();
    const details = await session.problem(problem);
    const load = vi.fn().mockResolvedValue([
      { languageId: languageId("2"), text: "-O3" },
      { languageId: lang, text: "-std=gnu99 -lm" },
    ]);
    app.setSession({
      ...session,
      status: () => Promise.resolve({ ...status, problems: [details] }),
      problem: () => Promise.resolve({ ...details, languages: [lang] }),
      compilerOptions: { load },
    });
    const localRun = vi.fn<(_props: WorkspaceLocalRunSlotProps) => null>(() => null);
    render(
      <ContestAppProvider app={app} router={createMockRouter()}>
        <ProblemWorkspace
          contestId={TEST_CONTEST_REF.contestId}
          problemId="1"
          renderLocalRun={localRun}
        />
      </ContestAppProvider>,
    );
    await waitFor(() => {
      expect(localRun.mock.lastCall?.[0].contestRef).toEqual(TEST_CONTEST_REF);
      expect(localRun.mock.lastCall?.[0].loadPublishedCompilerOptions).toBeTypeOf("function");
    });
    expect(load).not.toHaveBeenCalled();
    const props = localRun.mock.lastCall?.[0];
    await expect(props?.loadPublishedCompilerOptions?.(new AbortController().signal)).resolves.toBe(
      "-std=gnu99 -lm",
    );
    app.dispose();
  });
});
