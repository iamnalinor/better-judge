import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import {
  formatMoscowDeadline,
  providerError,
  redactDiagnosticSecrets,
  redactStderrSecrets,
} from "@better-judge/contract";

import { ContestAppProvider } from "../src/app/contest-app-provider.tsx";
import { createContestApp } from "../src/app/create-contest-app.ts";
import { en } from "../src/english.ts";
import { type Messages, MessagesContext, ru } from "../src/i18n/messages.ts";
import { plural } from "../src/i18n/plural.ts";
import { verdictInfo } from "../src/kit/display/verdict.tsx";
import { formatInlineError } from "../src/screens/parts/error-view.ts";
import {
  formatDeadlineNote,
  formatMemoryBytes,
  formatTimeMs,
} from "../src/screens/parts/format.ts";
import { PageQueryError } from "../src/screens/parts/page-query-error.tsx";
import { AskStatus, noticeOf } from "../src/screens/questions/ask-notice.tsx";
import {
  createMockProvider,
  createMockRouter,
  createMockSession,
  TEST_CONTEST_REF,
  TEST_INSTANCE,
} from "./support/mock-provider.ts";

it("has complete catalogs, including Russian and English plural categories", () => {
  expect(new Set(Object.keys(en))).toEqual(new Set(Object.keys(ru)));
  expect([1, 2, 5, 11, 21, 24].map((day) => ru.days(day))).toEqual([
    "1 день",
    "2 дня",
    "5 дней",
    "11 дней",
    "21 день",
    "24 дня",
  ]);
  expect([0, 1, 2].map((day) => en.days(day))).toEqual(["0 days", "1 day", "2 days"]);
  expect(plural(1.5, ["one", "few", "many", "fraction"])).toBe("fraction");
  expect(verdictInfo({ kind: "SV" }, en)).toEqual({ code: "SV", label: "Security violation" });
  expect(verdictInfo({ kind: "ST" }, en)).toEqual({ code: "ST", label: "Coding style violation" });
  expect(verdictInfo({ kind: "unknown", code: 42 }, en).label).toBe("Verdict #42");
});
it("formats Moscow deadlines, numbers and units by language", () => {
  const at = Date.UTC(2026, 2, 15, 20, 59);
  const closing = { at, blocksSubmission: true };
  expect(formatDeadlineNote(closing, en)).toBe("Submissions close after the deadline");
  expect(formatDeadlineNote(closing, ru)).toBe("После — посылки не принимаются");
  expect(formatDeadlineNote({ ...closing, note: "От жюри" }, en)).toBe("От жюри");
  expect(formatDeadlineNote({ at }, ru)).toBeUndefined();
  expect(formatMoscowDeadline(at, "long", "en")).toBe("15 March, 23:59 MSK");
  expect(formatMoscowDeadline(at, "long", "ru")).toBe("15 марта, 23:59 МСК");
  expect([ru, en].map((m) => m.number(0.5))).toEqual(["0,5", "0.5"]);
  expect([ru, en].map((m) => formatTimeMs(1250, m))).toEqual(["1,25 с", "1.25 s"]);
  expect([ru, en].map((m) => formatMemoryBytes(12.5 * 1024 ** 2, m))).toEqual([
    "12,5 МБ",
    "12.5 MB",
  ]);
});
it("redacts both languages without erasing a login failure or leaking secrets", () => {
  for (const phrase of ["Неверный логин или пароль", "Incorrect username or password"]) {
    expect(redactDiagnosticSecrets(`${phrase}: HTTP 403, SID=private`)).toBe(`${phrase}: HTTP 403`);
  }
  for (const m of [ru, en]) {
    expect(redactStderrSecrets("token=PLUS SID=private", m.redacted)).toBe(
      `token=PLUS SID=${m.redacted}`,
    );
    const error = providerError({ kind: "offline", retryable: true }, null, {
      uiDiagnostic: "Rejected password=private",
    });
    expect(formatInlineError(error, { m })).toBe(`${m.offline}: Rejected password=${m.redacted}`);
  }
});
it("renders an unresolved question in the current language, including the saved redaction", () => {
  const unresolved = {
    failure: { hasResponse: true, summary: "HTTP 502, Rejected password=[скрыто]" },
  };
  const tree = (m: Messages) => (
    <MessagesContext value={m}>
      <AskStatus isClosed={false} notice={noticeOf(unresolved, undefined, m)} />
    </MessagesContext>
  );
  const view = render(tree(ru));
  expect(screen.getByRole("alert")).toHaveTextContent(ru.serverError + ru.unconfirmedQuestion);
  view.rerender(tree(en));
  const alert = screen.getByRole("alert");
  expect(alert).toHaveTextContent(en.serverError + en.unconfirmedQuestion);
  expect(alert).toHaveTextContent("HTTP 502, Rejected password=[redacted]");
  expect(alert).not.toHaveTextContent(/\p{Script=Cyrillic}/u);
});
it("translates visible errors and notifications without recreating a contest session", () => {
  const app = createContestApp({ provider: createMockProvider(), instance: TEST_INSTANCE });
  const session = createMockSession();
  app.setSession(session);
  const value = app.getSession(TEST_CONTEST_REF);
  const error = providerError({ kind: "protocol", retryable: false }, null, {
    notice: "changePassword",
    httpStatus: 403,
  });
  const router = createMockRouter();
  const tree = (m: Messages) => (
    <MessagesContext value={m}>
      <ContestAppProvider app={app} router={router}>
        <PageQueryError error={error} onRetry={() => undefined} />
      </ContestAppProvider>
    </MessagesContext>
  );
  app.toasts.push({ title: (m) => m.stopped, durationMs: 0 });
  const view = render(tree(ru));
  expect(screen.getByText(ru.stopped)).toBeVisible();
  expect(screen.getByRole("alert")).toHaveTextContent(ru.changePassword.slice(0, -1));
  view.rerender(tree(en));
  expect(screen.getByText(en.stopped)).toBeVisible();
  expect(screen.getByRole("alert")).toHaveTextContent(en.changePassword.slice(0, -1));
  expect(value).toBeDefined();
  expect(app.getSession(TEST_CONTEST_REF)).toBe(value);
  app.dispose();
});
