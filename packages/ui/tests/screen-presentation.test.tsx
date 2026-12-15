import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { languageId, problemId, type RunDetails, runId } from "@better-judge/contract";
import { ContestAppProvider, createContestApp } from "@better-judge/ui";

import { diffStat, diffText } from "../src/local-run/diff.ts";
import { CompilerLog, firstErrorLine } from "../src/screens/parts/run-detail/compiler-log.tsx";
import { ProtocolSection } from "../src/screens/parts/run-detail/protocol-section.tsx";
import { RunVerdict } from "../src/screens/parts/run-detail/run-verdict.tsx";
import { LangPicker } from "../src/screens/workspace/lang-picker.tsx";
import { ProblemRow } from "../src/screens/workspace/problem-list.tsx";
import { MarkdownStatementBody } from "../src/screens/workspace/statement/markdown-view.tsx";
import {
  createMockProvider,
  createMockRouter,
  TEST_CONTEST_REF,
  TEST_INSTANCE,
} from "./support/mock-provider.ts";

const problem = { id: problemId("1"), shortName: "A", viewable: true, submittable: true };
const pending: RunDetails = {
  id: runId("1"),
  problemId: problem.id,
  submittedAt: Date.now(),
  verdict: { kind: "RUN" },
  protocolDepth: "verdict",
};

describe("run presentation", () => {
  it("announces checking without placing the elapsed time in the live region", () => {
    render(
      <>
        <ProblemRow isCurrent onPick={vi.fn()} problem={problem} result={pending} />
        <RunVerdict run={pending} size="panel" />
      </>,
    );
    expect(screen.getByRole("button", { name: /проверяется/u })).toBeVisible();
    expect(screen.getByTitle("Прошло с момента отправки").closest("[aria-live]")).toBeNull();
  });

  it("opens the first failed test when polling returns a protocol and respects manual closing", async () => {
    const app = createContestApp({ provider: createMockProvider(), instance: TEST_INSTANCE });
    const router = createMockRouter();
    const view = (run: RunDetails) => (
      <ContestAppProvider app={app} router={router}>
        <ProtocolSection contestRef={TEST_CONTEST_REF} run={run} size="panel" />
      </ContestAppProvider>
    );
    const display = render(view(pending));
    const completed: RunDetails = {
      ...pending,
      verdict: { kind: "WA" },
      protocolDepth: "tests",
      tests: [{ number: 2, verdict: { kind: "WA" }, comment: "Описание ошибки" }],
    };
    display.rerender(view(completed));
    const toggle = screen.getByRole("button", { expanded: true });
    expect(screen.getByText("Описание ошибки")).toBeVisible();
    expect(screen.queryByText(/^(Время|Память)/u)).toBeNull();
    await userEvent.click(toggle);
    display.rerender(view({ ...completed }));
    expect(screen.getByRole("button", { expanded: false })).toBeVisible();
    expect(screen.queryByText("Описание ошибки")).toBeNull();
    app.dispose();
  });

  it("only reserves columns for reported metrics, including zero", () => {
    const app = createContestApp({ provider: createMockProvider(), instance: TEST_INSTANCE });
    const router = createMockRouter();
    const view = (metrics: { timeMs?: number; memoryBytes?: number }, size: "page" | "panel") => (
      <ContestAppProvider app={app} router={router}>
        <ProtocolSection
          contestRef={TEST_CONTEST_REF}
          run={{
            ...pending,
            verdict: { kind: "WA" },
            protocolDepth: "tests",
            tests: [
              { number: 1, verdict: { kind: "OK" } },
              { number: 2, verdict: { kind: "WA" }, comment: "WA", ...metrics },
            ],
          }}
          size={size}
        />
      </ContestAppProvider>
    );
    const display = render(view({}, "page"));
    expect(screen.queryByText(/^(Время|Память)/u)).toBeNull();
    expect(screen.queryByText("—")).toBeNull();
    display.rerender(view({ timeMs: 0 }, "page"));
    expect(screen.getByText("0 мс")).toBeVisible();
    expect(screen.getByText("—")).toBeVisible();
    expect(screen.queryByText("Память")).toBeNull();
    display.rerender(view({ memoryBytes: 1024 }, "page"));
    expect(screen.getByText("1 КБ")).toBeVisible();
    expect(screen.queryByText("Время")).toBeNull();
    display.rerender(view({ memoryBytes: 1024 }, "panel"));
    expect(screen.getByText("Память: 1 КБ")).toBeVisible();
    expect(screen.queryByText(/^Время/u)).toBeNull();
    app.dispose();
  });

  it("selects the error after a warning and links Python traceback lines", async () => {
    const log = "solution.c:2:5: warning: unused\nsolution.c:9:8: error: invalid initializer";
    expect(firstErrorLine(log)).toBe(9);
    const jump = vi.fn();
    render(
      <CompilerLog
        isPage
        log={'  File "main.py", line 7\nSyntaxError: invalid syntax'}
        onJumpLine={jump}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "line 7" }));
    expect(jump).toHaveBeenCalledWith(7);
  });

  it("keeps context and line numbers for large source diffs with one edit", () => {
    const original = Array.from({ length: 620 }, (_, index) => `line ${index}`);
    const changed = original.with(450, "replacement");
    const rows = diffText(original.join("\n"), changed.join("\n"));
    expect(diffStat(rows)).toEqual({ added: 1, removed: 1 });
    expect(rows[449]).toMatchObject({ kind: "same", prevLine: 450, curLine: 450 });
    expect(rows.at(-1)).toMatchObject({ kind: "same", prevLine: 620, curLine: 620 });
  });
});

describe("workspace controls", () => {
  it("can pick a language with the keyboard and returns focus to the trigger", async () => {
    const first = languageId("1");
    const second = languageId("2");
    const selected = vi.fn();
    const user = userEvent.setup();
    render(
      <LangPicker
        languages={[
          { id: first, shortName: "gcc", name: "GNU C" },
          { id: second, shortName: "python", name: "Python" },
        ]}
        onChange={selected}
        value={first}
      />,
    );
    const trigger = screen.getByRole("button", { name: "Язык: GNU C" });
    trigger.focus();
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("option", { selected: true })).toHaveFocus();
    await user.keyboard("{ArrowDown}{Enter}");
    expect(selected).toHaveBeenCalledWith(second);
    expect(trigger).toHaveFocus();
    await user.keyboard("{Enter}{Escape}");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(trigger).toHaveFocus();
  });

  it("preserves ordered starts, task status, and same-tab internal links", () => {
    render(
      <MarkdownStatementBody
        body={
          "3. first\n\n- [x] done\n- [ ] todo\n\n[Inside](#here) [Reference](https://example.test/)"
        }
      />,
    );
    expect(screen.getAllByRole("list")[0]).toHaveAttribute("start", "3");
    expect(screen.getAllByRole("checkbox")[0]).toBeChecked();
    expect(screen.getAllByRole("checkbox")[1]).not.toBeChecked();
    expect(screen.getByRole("link", { name: "Inside" })).not.toHaveAttribute("target");
    expect(screen.getByRole("link", { name: "Reference" })).toHaveAttribute("target", "_blank");
  });
});
