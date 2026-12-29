import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import type { DeadlineFailure, DeadlinePublication } from "@better-judge/contract";

import { ContestTime } from "../src/screens/contests/contest-timing.tsx";
import { formatShortDate } from "../src/screens/parts/format.ts";

it.each([true, false])(
  "shows Moscow time in the deadline column (course deadline: %s)",
  (isCourse) => {
    vi.stubEnv("TZ", "Europe/Berlin");
    try {
      const at = Date.UTC(2026, 11, 25, 21, 30);
      render(
        <ContestTime
          deadline={isCourse ? { at, title: "Дедлайн" } : undefined}
          endsAt={at}
          now={at - 172_800_000}
          phase="open"
          publication={undefined}
        />,
      );
      expect(screen.getByText("26 дек, 00:30 МСК")).toBeVisible();
      expect(formatShortDate(at)).toBe("25 дек, 22:30");
    } finally {
      vi.unstubAllEnvs();
    }
  },
);

const now = Date.UTC(2026, 11, 12, 0);
const renderTime = (publication?: DeadlinePublication, isLoading = false) => {
  const deadline =
    publication?.kind === "date"
      ? { at: now + 172_800_000, title: "Дедлайн", publication }
      : undefined;
  return render(
    <ContestTime
      deadline={deadline}
      endsAt={deadline?.at}
      isLoading={isLoading}
      now={now}
      phase="open"
      publication={publication}
    />,
  );
};

const why = /Почему дедлайн/u;
const http = { kind: "http", status: 503 } as const;

it("reserves the row during a pending attempt and leaves a dash when a contest is not listed", () => {
  const pending = renderTime(undefined, true);
  expect(pending.container.querySelector("[data-bj-deadline-skeleton]")).toBeInTheDocument();
  expect(screen.queryByText("Неизвестен")).toBeNull();
  pending.unmount();
  renderTime();
  expect(screen.getByText("—")).toBeVisible();
  expect(screen.queryByRole("button", { name: why })).toBeNull();
});

it.each(["date", "none"] as const)("keeps a confirmed %s free of warnings", (kind) => {
  renderTime({ kind, confirmedAt: now, stale: false });
  expect(screen.getByText(kind === "none" ? "Без срока" : /^14 дек, 03:00/u)).toBeVisible();
  expect(screen.queryByRole("button", { name: why })).toBeNull();
});

it.each([
  ["date", 10_800_000, "Показан последний известный дедлайн, проверен 3 часа назад."],
  ["none", 59_999, "Дедлайна не было при последней проверке только что."],
] as const)("explains a stale %s on focus", (kind, age, sentence) => {
  renderTime({ kind, confirmedAt: now - age, stale: true, reason: http });
  const button = screen.getByRole("button", { name: "Почему дедлайн не подтверждён" });
  fireEvent.focus(button);
  expect(screen.getByRole("tooltip")).toHaveTextContent(
    `${sentence} Страница курса недоступна: HTTP 503`,
  );
  fireEvent.keyDown(button, { key: "Escape" });
  expect(screen.queryByRole("tooltip")).toBeNull();
});

const cases: readonly (readonly [DeadlineFailure, string])[] = [
  [{ kind: "date" }, "На странице курса не распознана дата"],
  [{ kind: "structure" }, "Не удалось разобрать страницу курса"],
  [{ kind: "absent" }, "Не удалось определить твою группу на странице курса"],
  [{ kind: "timeout", timeoutMs: 8000 }, "Страница курса не ответила за 8 с"],
  [{ kind: "network", message: "Failed to fetch" }, "Страница курса недоступна: Failed to fetch"],
];

it.each(cases)("describes an unknown deadline on click for %j", (reason, sentence) => {
  renderTime({ kind: "unknown", reason });
  expect(screen.getByText("Неизвестен")).toBeInTheDocument();
  expect(screen.getByText("Дедлайн неизвестен")).toBeInTheDocument();
  const button = screen.getByRole("button", { name: "Почему дедлайн неизвестен" });
  fireEvent.click(button);
  expect(button).toHaveAccessibleDescription(`Не удалось уточнить дедлайн. ${sentence}`);
});

it("writes a fractional timeout with a comma", () => {
  renderTime({ kind: "unknown", reason: { kind: "timeout", timeoutMs: 1500 } });
  fireEvent.focus(screen.getByRole("button", { name: why }));
  expect(screen.getByRole("tooltip")).toHaveTextContent("Страница курса не ответила за 1,5 с");
});
