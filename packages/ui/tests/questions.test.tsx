import type { JSX } from "react";

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  type ClarificationQuestion,
  type ClarificationSummary,
  type ClarsFeature,
  type ContestRef,
  type ContestSession,
  problemId,
  providerError,
} from "@better-judge/contract";
import {
  ContestAppProvider,
  ContestNavTabs,
  createContestApp,
  JuryNotices,
} from "@better-judge/ui";
import { reactRouterAdapter } from "@better-judge/ui/react-router";
import { ProblemWorkspace, QuestionsView } from "@better-judge/ui/screens";

import { acquireAttemptLock } from "../src/screens/questions/attempt-lock.ts";
import { editDraftItem } from "../src/screens/questions/draft-store.ts";
import {
  didResolveQuestionDraft,
  loadQuestionDraft,
  questionDraftKey,
} from "../src/screens/questions/question-draft.ts";
import { pushSessionToast } from "../src/screens/questions/session-toast.ts";
import { buildThreads, type Message } from "../src/screens/questions/threads.ts";
import {
  createMockProvider,
  createMockSession,
  TEST_CONTEST_REF,
  TEST_INSTANCE,
  TEST_USER,
} from "./support/mock-provider.ts";
import {
  advance,
  clearDraft,
  contestWithDraft,
  prepareDraft,
  settle,
} from "./support/submission-workspace.tsx";
import { renderedToasts } from "./support/toasts.ts";

vi.mock("../src/editor/monaco-loader.ts", () => ({
  loadMonaco: () => Promise.withResolvers<never>().promise,
  preloadMonaco: () => undefined,
}));

type Entry = Partial<
  Pick<ClarificationSummary, "isAnswered" | "isUnread" | "kind" | "problemId" | "subject">
> & {
  readonly id: string;
  readonly body: string;
  readonly quote?: string;
};

const draftKey = questionDraftKey(TEST_CONTEST_REF, TEST_USER.id);
const recoveryTitle = "Непонятно, дошёл ли вопрос";
const resumeLabel = "Вопроса нет — вернуться к черновику";
const recovery = () => within(screen.getByRole("region", { name: recoveryTitle }));
const TEXT = "Могут ли числа быть отрицательными?";
const ownQuestion = (id: string, part: Partial<Entry> = {}): Entry => ({ id, body: TEXT, ...part });
const announcement: Entry = {
  id: "9",
  kind: "announcement",
  isUnread: true,
  subject: "Продление",
  body: "Ещё 30 минут.",
};

const summaryOf = ({ body: _body, quote: _quote, ...part }: Entry): ClarificationSummary => ({
  kind: "question",
  isAnswered: false,
  isUnread: false,
  subject: "",
  sentAt: 1_000_000,
  ...part,
});

/** The jury's side of the contest: tests change `entries` and `canAsk` between polls. */
const jury = (entries: Entry[] = [], canAsk = true) => {
  const ask = vi.fn(({ body, ...rest }: ClarificationQuestion): Promise<void> => {
    entries.unshift(
      ownQuestion(String(entries.length + 1), {
        body,
        ...(rest.problemId !== undefined && { problemId: rest.problemId }),
      }),
    );
    return Promise.resolve();
  });
  const list = vi.fn(() =>
    Promise.resolve({ canAsk: state.canAsk, messages: entries.map((entry) => summaryOf(entry)) }),
  );
  const read = vi.fn((id: string) => {
    const entry = entries.find((item) => item.id === id);
    return entry === undefined
      ? Promise.reject(new Error("Unknown message"))
      : Promise.resolve({ ...entry, ...summaryOf(entry) });
  });
  const beforeAsk = vi.fn(() => Promise.resolve());
  const state = { ask, beforeAsk, canAsk, entries, list, read };
  return state;
};

const adapter = reactRouterAdapter("/ejudge");

const mount = async (
  judge: ReturnType<typeof jury> | undefined,
  { path = "problem/1", ...features }: Partial<ClarsFeature> & { readonly path?: string } = {},
) => {
  const base = await contestWithDraft(
    () => Promise.reject(new Error("No submissions here")),
    () => Promise.resolve([]),
  );
  const session: ContestSession = {
    ...base,
    ...(judge !== undefined && {
      clars: {
        ask: async (question, _signal, beforeSend) => {
          await judge.beforeAsk();
          await beforeSend?.(judge.entries.map(({ id }) => id));
          await judge.ask(question);
        },
        hasSubject: true,
        list: judge.list,
        read: judge.read,
        ...features,
      },
    }),
  };
  const app = createContestApp({
    provider: createMockProvider({ login: () => Promise.resolve({ ...session }) }),
    instance: TEST_INSTANCE,
  });
  app.setSession(session);
  const screens = (): JSX.Element => (
    <ContestAppProvider app={app} router={adapter}>
      <MemoryRouter initialEntries={[`/ejudge/contests/2401/${path}`]}>
        <ContestNavTabs contestId="2401" />
        <Routes>
          <Route
            element={<ProblemWorkspace />}
            path="/ejudge/contests/:contestId/problem/:problemId?"
          />
          <Route element={<QuestionsView />} path="/ejudge/contests/:contestId/questions" />
        </Routes>
      </MemoryRouter>
    </ContestAppProvider>
  );
  render(screens());
  await settle();
  return app;
};

const askButton = () => screen.queryByRole("button", { name: "Задать вопрос" });
const tab = (name = /Вопросы/u) => screen.queryByRole("link", { name });
const field = (name: string) => screen.getByLabelText(name, { exact: true });
const openForm = () => {
  fireEvent.click(screen.getByRole("button", { name: "Задать вопрос" }));
};
const typeQuestion = () => {
  fireEvent.change(field("Вопрос"), { target: { value: TEXT } });
};
const dialogButton = (name: string) =>
  within(screen.getByRole("dialog")).getByRole("button", { name });
const sendForm = async () => {
  fireEvent.click(dialogButton("Отправить"));
  await settle();
};

beforeEach(prepareDraft);
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  cleanup();
  clearDraft();
});

describe("asking the jury from a problem", () => {
  it("sends the question about the open problem and brings in the tab", async () => {
    const judge = jury();
    await mount(judge);
    expect(tab()).toBeNull();
    openForm();
    expect(field("Задача")).toHaveValue("1");
    expect(dialogButton("Отправить")).toBeDisabled();
    typeQuestion();
    fireEvent.keyDown(field("Вопрос"), { key: "Enter", ctrlKey: true });
    fireEvent.keyDown(field("Вопрос"), { key: "Enter", ctrlKey: true });
    await settle();
    expect(judge.ask).toHaveBeenCalledExactlyOnceWith({
      body: TEXT,
      problemId: "1",
      subject: "",
    });
    await advance(500);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(tab()?.parentElement).toHaveClass("bj-tab-appear");
    expect(screen.getByRole("heading", { name: /A\+B/u })).toBeInTheDocument();
    // The text is gone only now that the judge has it.
    openForm();
    expect(field("Вопрос")).toHaveValue("");
    fireEvent.click(dialogButton("Закрыть"));
    fireEvent.click(screen.getByRole("button", { name: /^Вопрос отправлен/u }));
    await settle();
    expect(screen.getByRole("heading", { level: 1, name: "Вопросы" })).toBeInTheDocument();
    expect(screen.getByText(TEXT)).toBeInTheDocument();
    expect(screen.getByText("Жюри ещё не ответило")).toBeInTheDocument();
  });

  it("prevents implicit Enter in the subject and resets the form during close", async () => {
    const judge = jury();
    await mount(judge);
    openForm();
    typeQuestion();
    expect(fireEvent.keyDown(field("Тема"), { key: "Enter" })).toBe(false);
    expect(judge.ask).not.toHaveBeenCalled();
    await sendForm();
    openForm();
    expect(field("Вопрос")).toHaveValue("");
  });

  it("keeps one draft for the contest across problems and page loads", async () => {
    const judge = jury();
    await mount(judge);
    openForm();
    typeQuestion();
    fireEvent.change(field("Тема"), { target: { value: "Про ноль" } });
    cleanup();
    await mount(judge, { path: "problem/2" });
    openForm();
    expect(field("Вопрос")).toHaveValue(TEXT);
    expect(field("Тема")).toHaveValue("Про ноль");
    expect(field("Задача")).toHaveValue("2");
    fireEvent.change(field("Задача"), { target: { value: "" } });
    await sendForm();
    expect(judge.ask.mock.lastCall?.[0]).toMatchObject({ problemId: undefined });
  });

  it("shows the cause of a rejection and keeps the text for another attempt", async () => {
    const judge = jury();
    judge.ask.mockRejectedValueOnce(
      providerError({ kind: "forbidden", retryable: false }, null, {
        reason: "ERR_CLAR_QUOTA_EXCEEDED",
        notice: "questionLimit",
      }),
    );
    await mount(judge);
    openForm();
    typeQuestion();
    await sendForm();
    expect(judge.ask).toHaveBeenCalledTimes(1);
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Вопрос не отправлен");
    expect(alert).toHaveTextContent("Вопрос слишком длинный");
    expect(alert).toHaveTextContent("ERR_CLAR_QUOTA_EXCEEDED");
    expect(within(alert).getByRole("button", { name: "Скопировать ошибку" })).toBeInTheDocument();
    expect(field("Вопрос")).toHaveValue(TEXT);
    await sendForm();
    expect(judge.ask).toHaveBeenCalledTimes(2);
  });

  it("asks no provider for a subject it does not support and warns about the length", async () => {
    await mount(jury(), { hasSubject: false, isLikelyTooLong: () => true });
    openForm();
    expect(screen.queryByLabelText("Тема")).toBeNull();
    expect(screen.getByText(/Лучше сократить/u)).toBeInTheDocument();
  });
});

const unknownOutcome = () =>
  providerError({ kind: "submitOutcomeUnknown", retryable: false }, null);

const loseReply = async (judge: ReturnType<typeof jury>, hasArrived: boolean) => {
  judge.ask.mockImplementationOnce(({ body }) => {
    if (hasArrived) {
      judge.entries.unshift(ownQuestion("5", { body, problemId: problemId("1") }));
    }
    return Promise.reject(unknownOutcome());
  });
  await mount(judge);
  openForm();
  typeQuestion();
  await sendForm();
  expect(screen.getByRole("alert")).not.toHaveTextContent(recoveryTitle);
  expect(screen.getByRole("alert")).toHaveTextContent("Связь прервалась до ответа сервера.");
  expect(field("Вопрос")).toBeDisabled();
  expect(dialogButton("Перейти в вопросы")).toHaveFocus();
  expect(within(screen.getByRole("dialog")).queryByText("Отправить")).toBeNull();
  await advance(10);
  fireEvent.click(dialogButton("Перейти в вопросы"));
  await advance(hasArrived ? 200 : 10_000);
  await settle();
};

describe("a question with an unknown outcome", () => {
  it("keeps the original question locked across a reload while the POST is pending", async () => {
    const judge = jury();
    const pending = Promise.withResolvers<undefined>();
    judge.ask.mockReturnValueOnce(pending.promise);
    await mount(judge);
    openForm();
    typeQuestion();
    await sendForm();
    expect(field("Вопрос")).toHaveAttribute("readonly");
    expect(field("Вопрос")).toHaveFocus();
    cleanup();
    await mount(judge, { path: "problem/2" });
    openForm();
    expect(field("Вопрос")).toHaveValue(TEXT);
    expect(field("Вопрос")).toBeDisabled();
    expect(field("Задача")).toHaveValue("1");
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Текст сохранён. Загляни в «Вопросы», чтобы жюри не получило его дважды.",
    );
    expect(screen.getByRole("alert")).not.toHaveTextContent(/Связь прервалась|Сервер вернул/u);
    expect(judge.ask).toHaveBeenCalledTimes(1);
    pending.reject(unknownOutcome());
    await settle();
  });

  it("does not lose the draft or allow a duplicate for a different new question", async () => {
    const judge = jury();
    judge.ask.mockImplementationOnce(() => {
      judge.entries.push(ownQuestion("5", { problemId: problemId("2") }));
      return Promise.reject(unknownOutcome());
    });
    await loseReply(judge, false);
    expect(askButton()).toBeNull();
    expect(recovery().getByRole("heading", { level: 3 })).toHaveTextContent("A+B");
    expect(recovery().getByText(TEXT)).toBeInTheDocument();
    expect(recovery().getByRole("status")).toHaveTextContent("Сравни его со списком ниже");
    expect(recovery().getByRole("button", { name: resumeLabel })).not.toHaveFocus();
    expect(recovery().getByRole("button", { name: "Вопрос есть" })).not.toHaveFocus();
    expect(judge.ask).toHaveBeenCalledTimes(1);
  });

  it("excludes an identical question added after the last poll but before sending", async () => {
    const judge = jury();
    await mount(judge);
    judge.entries.push(ownQuestion("3", { problemId: problemId("1") }));
    judge.ask.mockRejectedValueOnce(unknownOutcome());
    openForm();
    typeQuestion();
    await sendForm();
    fireEvent.click(dialogButton("Перейти в вопросы"));
    await advance(10_000);
    openForm();
    expect(field("Вопрос")).toHaveValue(TEXT);
    expect(field("Вопрос")).toBeEnabled();
  });

  it("keeps the copyable gateway error across a reload without persisting secrets", async () => {
    userEvent.setup();
    const write = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
    const judge = jury();
    judge.ask.mockRejectedValueOnce(
      providerError({ kind: "submitOutcomeUnknown", retryable: false }, "raw cause", {
        httpStatus: 502,
        uiDiagnostic: "Bad gateway, SID=private",
      }),
    );
    await mount(judge);
    openForm();
    typeQuestion();
    await sendForm();
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(
      "Сервер вернул ошибку — загляни в «Вопросы», может, вопрос уже отправился. Текст сохранится.",
    );
    expect(alert).not.toHaveTextContent(recoveryTitle);
    expect(within(alert).getByText("Сервер вернул ошибку")).toHaveClass("font-semibold");
    expect(alert).not.toHaveTextContent("Связь прервалась");
    expect(alert).toHaveTextContent("HTTP 502, Bad gateway");
    const saved = localStorage.getItem(questionDraftKey(TEST_CONTEST_REF, TEST_USER.id));
    expect(saved).not.toMatch(/private|raw cause/u);
    cleanup();
    await mount(judge);
    openForm();
    const restored = screen.getByRole("alert");
    expect(restored.textContent).toBe(alert.textContent);
    expect(field("Вопрос")).toBeDisabled();
    fireEvent.click(within(restored).getByRole("button", { name: "Скопировать ошибку" }));
    await settle();
    expect(write).toHaveBeenCalledWith("HTTP 502, Bad gateway");
  });

  it.each([
    [502, "Bad gateway"],
    [200, "Не удалось распознать ответ на отправку вопроса"],
  ] as const)(
    "shows HTTP %i and allows a retry after confirmed absence",
    async (status, uiDiagnostic) => {
      const judge = jury();
      judge.ask.mockRejectedValueOnce(
        providerError({ kind: "protocol", retryable: true }, null, {
          requestDiagnostic: {
            operation: "submit-clar",
            resource: "https://judge.invalid",
            status,
          },
          uiDiagnostic,
          notice: "questionServerError",
        }),
      );
      await mount(judge);
      openForm();
      typeQuestion();
      await sendForm();
      const alert = screen.getByRole("alert");
      expect(alert).toHaveTextContent(
        "Сервер вернул ошибку — вопрос не был отправлен. Попробуй ещё раз.",
      );
      expect(alert).not.toHaveTextContent("Вопрос не отправлен");
      expect(alert).toHaveTextContent(`HTTP ${status}`);
      expect(alert).toHaveTextContent(uiDiagnostic);
      expect(within(alert).getByRole("button", { name: "Скопировать ошибку" })).toBeInTheDocument();
      expect(dialogButton("Отправить")).toBeEnabled();
    },
  );

  it("shows an unreadable HTTP 200 as a server reply with the parsing error", async () => {
    const judge = jury();
    judge.ask.mockRejectedValueOnce(
      providerError({ kind: "submitOutcomeUnknown", retryable: false }, null, {
        requestDiagnostic: {
          operation: "submit-clar",
          resource: "https://judge.invalid",
          status: 200,
        },
        uiDiagnostic: "Не удалось распознать ответ на отправку вопроса",
      }),
    );
    await mount(judge);
    openForm();
    typeQuestion();
    await sendForm();
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Сервер вернул ошибку");
    expect(alert).toHaveTextContent("HTTP 200");
    expect(alert).toHaveTextContent("Не удалось распознать ответ на отправку вопроса");
  });

  it.each(["TypeError: Failed to fetch", "Timeout after 30000 ms"])(
    "shows the connection failure when no reply arrived (%s)",
    async (uiDiagnostic) => {
      const judge = jury();
      judge.ask.mockRejectedValueOnce(
        providerError({ kind: "submitOutcomeUnknown", retryable: false }, null, {
          uiDiagnostic,
        }),
      );
      await mount(judge);
      openForm();
      typeQuestion();
      await sendForm();
      const alert = screen.getByRole("alert");
      expect(alert).toHaveTextContent("Связь прервалась до ответа сервера.");
      expect(alert).toHaveTextContent(uiDiagnostic);
      expect(within(alert).getByRole("button", { name: "Скопировать ошибку" })).toBeInTheDocument();
    },
  );

  it("disables another tab's open form and then clears it when the question arrives", async () => {
    const judge = jury();
    await mount(judge);
    openForm();
    typeQuestion();
    const key = questionDraftKey(TEST_CONTEST_REF, TEST_USER.id);
    localStorage.setItem(
      key,
      JSON.stringify({ body: TEXT, problemId: "2", unresolved: { before: [] } }),
    );
    act(() => {
      globalThis.dispatchEvent(new StorageEvent("storage", { key }));
    });
    expect(field("Вопрос")).toBeDisabled();
    expect(field("Задача")).toHaveValue("2");
    localStorage.removeItem(key);
    act(() => {
      globalThis.dispatchEvent(new StorageEvent("storage", { key }));
    });
    expect(field("Вопрос")).toHaveValue("");
    expect(dialogButton("Отправить")).toBeDisabled();
    expect(judge.ask).not.toHaveBeenCalled();
  });

  it("keeps a newer draft when the previous send finishes", async () => {
    const judge = jury();
    const pending = Promise.withResolvers<undefined>();
    judge.ask.mockReturnValueOnce(pending.promise);
    await mount(judge);
    openForm();
    typeQuestion();
    await sendForm();
    const key = questionDraftKey(TEST_CONTEST_REF, TEST_USER.id);
    localStorage.setItem(key, JSON.stringify({ body: "Следующий вопрос" }));
    pending.resolve(undefined);
    await settle();
    openForm();
    expect(field("Вопрос")).toHaveValue("Следующий вопрос");
  });

  it("waits for the receipt lookup's Retry-After before refreshing the list", async () => {
    const judge = jury();
    await mount(judge);
    const calls = judge.list.mock.calls.length;
    judge.ask.mockRejectedValueOnce(
      providerError({ kind: "submitOutcomeUnknown", retryable: false }, null, {
        retryAt: Date.now() + 300_000,
      }),
    );
    openForm();
    typeQuestion();
    await sendForm();
    fireEvent.click(dialogButton("Перейти в вопросы"));
    await advance(299_000);
    expect(judge.list).toHaveBeenCalledTimes(calls);
    await advance(2000);
    expect(judge.list).toHaveBeenCalledTimes(calls + 1);
  });

  it("does not settle a lost receipt from a poll that started before the send", async () => {
    const judge = jury([ownQuestion("1")]);
    await mount(judge, { path: "questions" });
    const old = Promise.withResolvers<Awaited<ReturnType<typeof judge.list>>>();
    judge.list.mockReturnValueOnce(old.promise);
    await advance(20_000);
    judge.ask.mockRejectedValueOnce(unknownOutcome());
    judge.list.mockRejectedValueOnce(new Error("Cannot verify"));
    openForm();
    typeQuestion();
    await sendForm();
    old.resolve({ canAsk: true, messages: [summaryOf(ownQuestion("1"))] });
    await settle();
    fireEvent.click(dialogButton("Перейти в вопросы"));
    await advance(200);
    expect(askButton()).toBeNull();
    const alert = screen.getByRole("alert");
    expect(recovery().getByRole("alert")).toBe(alert);
    expect(alert).toHaveTextContent("Список не обновился: Error: Cannot verify");
    expect(within(alert).getByRole("button", { name: "Скопировать ошибку" })).toBeInTheDocument();
    expect(recovery().queryByText(resumeLabel)).toBeNull();
    fireEvent.click(within(alert).getByRole("button", { name: "Повторить" }));
    await advance(10_000);
    await settle();
    expect(askButton()).toBeInTheDocument();
    expect(screen.getByText("Вопрос не отправлен")).toBeInTheDocument();
    expect(loadQuestionDraft(draftKey)).toEqual({ body: TEXT, subject: "" });
    expect(judge.ask).toHaveBeenCalledTimes(1);
  });

  it("drops the draft once the question is in the list", async () => {
    const judge = jury([ownQuestion("1")]);
    await loseReply(judge, true);
    expect(screen.getByText("Вопрос отправлен")).toBeInTheDocument();
    openForm();
    expect(field("Вопрос")).toHaveValue("");
    expect(judge.ask).toHaveBeenCalledTimes(1);
  });

  it("allows another attempt once the list has no such question", async () => {
    // An older question with the same text is not the lost one.
    const judge = jury([ownQuestion("1")]);
    await loseReply(judge, false);
    expect(screen.getByText("Вопрос не отправлен")).toBeInTheDocument();
    expect(screen.getByText("Нет ответа сервера")).toHaveClass("wrap-anywhere");
    openForm();
    expect(field("Вопрос")).toHaveValue(TEXT);
    expect(field("Вопрос")).toBeEnabled();
    await sendForm();
    expect(judge.ask).toHaveBeenCalledTimes(2);
  });
});

const change = async (value: null | string) => {
  if (value === null) {
    localStorage.removeItem(draftKey);
  } else {
    localStorage.setItem(draftKey, value);
  }
  act(() => {
    globalThis.dispatchEvent(new StorageEvent("storage", { key: draftKey }));
  });
  await settle();
};

const refuse = (isRefused: (value: string) => boolean) => {
  const store = localStorage;
  return vi.spyOn(Storage.prototype, "setItem").mockImplementation((key, value) => {
    if (key === draftKey && isRefused(value)) {
      throw new DOMException("full", "QuotaExceededError");
    }
    store[key] = value;
  });
};

const isLeavingGuarded = () => {
  const event = new Event("beforeunload", { cancelable: true });
  globalThis.dispatchEvent(event);
  return event.defaultPrevented;
};

describe("one draft in several tabs", () => {
  it("does not send a draft that another tab is already sending", async () => {
    const judge = jury();
    await mount(judge);
    openForm();
    typeQuestion();
    // The other tab has marked the draft, but the event has not come yet.
    const taken = { attempt: "other", sentAt: Date.now() };
    localStorage.setItem(draftKey, JSON.stringify({ body: TEXT, subject: "", unresolved: taken }));
    await sendForm();
    expect(judge.ask).not.toHaveBeenCalled();
    expect(judge.beforeAsk).not.toHaveBeenCalled();
    expect(loadQuestionDraft(draftKey).unresolved).toEqual(taken);
  });

  it("marks the draft before the first request and cancels the send once it has changed", async () => {
    const judge = jury();
    const reading = Promise.withResolvers<undefined>();
    judge.beforeAsk.mockReturnValueOnce(reading.promise);
    await mount(judge);
    openForm();
    typeQuestion();
    await sendForm();
    expect(loadQuestionDraft(draftKey).unresolved?.attempt).toBeTypeOf("string");
    await change(JSON.stringify({ body: "Следующий вопрос", subject: "" }));
    reading.resolve(undefined);
    await settle();
    expect(judge.ask).not.toHaveBeenCalled();
    expect(loadQuestionDraft(draftKey)).toEqual({ body: "Следующий вопрос", subject: "" });
    expect(screen.getByRole("alert")).toHaveTextContent("в другой вкладке");
  });

  it.each(["sent", "lost"])("leaves a later attempt alone when its own is %s", async (result) => {
    const judge = jury();
    const pending = Promise.withResolvers<undefined>();
    judge.ask.mockReturnValueOnce(pending.promise);
    await mount(judge);
    openForm();
    typeQuestion();
    await sendForm();
    const later = { body: TEXT, subject: "", unresolved: { attempt: "later", before: [] } };
    await change(JSON.stringify({ ...later, problemId: "1" }));
    if (result === "sent") {
      pending.resolve(undefined);
    } else {
      pending.reject(unknownOutcome());
    }
    await settle();
    expect(loadQuestionDraft(draftKey)).toEqual({ ...later, problemId: "1" });
  });

  it("does not offer a second send while a slow one can still be running", async () => {
    await mount(jury(), { path: "questions" });
    await change(
      JSON.stringify({ body: TEXT, unresolved: { attempt: "x", before: [], sentAt: Date.now() } }),
    );
    await advance(30_000);
    expect(recovery().queryByText(resumeLabel)).toBeNull();
  });
});

describe("a draft that storage refuses", () => {
  it("keeps the text across screens and warns before the page closes", async () => {
    const spy = refuse(() => true);
    await mount(jury());
    openForm();
    typeQuestion();
    expect(isLeavingGuarded()).toBe(true);
    fireEvent.click(dialogButton("Закрыть"));
    await advance(500);
    openForm();
    expect(field("Вопрос")).toHaveValue(TEXT);
    spy.mockRestore();
    fireEvent.change(field("Вопрос"), { target: { value: `${TEXT}!` } });
    expect(isLeavingGuarded()).toBe(false);
    expect(localStorage.getItem(draftKey)).toContain(`${TEXT}!`);
  });

  it("leaves no sendable copy when there is no room for the mark", async () => {
    const judge = jury();
    judge.ask.mockRejectedValueOnce(unknownOutcome());
    await mount(judge);
    openForm();
    typeQuestion();
    const spy = refuse((value) => value.includes("unresolved"));
    await sendForm();
    expect(localStorage.getItem(draftKey)).toBeNull();
    fireEvent.click(dialogButton("Перейти в вопросы"));
    await advance(200);
    expect(recovery().getByText(TEXT)).toBeInTheDocument();
    expect(askButton()).toBeNull();
    spy.mockRestore();
    await advance(10_000);
    expect(isLeavingGuarded()).toBe(false);
  });
});

/** Holds every change of a shared draft, as another tab with the same lock would. */
const holdLocks = () => {
  const gate = Promise.withResolvers<undefined>();
  vi.stubGlobal("navigator", {
    clipboard: navigator.clipboard,
    onLine: navigator.onLine,
    userAgent: navigator.userAgent,
    locks: {
      request: async (_name: string, hasChanged: () => boolean) => {
        await gate.promise;
        return hasChanged();
      },
    },
  });
  return gate;
};

const signInAnother = async (app: Awaited<ReturnType<typeof mount>>) => {
  const session = app.getSession(TEST_CONTEST_REF);
  if (session === undefined) {
    throw new Error("Missing session");
  }
  await act(async () => {
    await app.logout(TEST_CONTEST_REF);
    app.setSession({ ...session, user: { ...session.user, id: "other", login: "other" } });
  });
};

describe("another participant signs in during a send", () => {
  it("does not send the question in their name after the draft is reserved", async () => {
    const judge = jury();
    const app = await mount(judge);
    openForm();
    typeQuestion();
    const gate = holdLocks();
    await sendForm();
    await signInAnother(app);
    gate.resolve(undefined);
    await settle();
    expect(judge.beforeAsk).not.toHaveBeenCalled();
    expect(judge.ask).not.toHaveBeenCalled();
    expect(loadQuestionDraft(draftKey)).toEqual({ body: TEXT, problemId: "1", subject: "" });
  });

  it("stops before the request while the list is being read", async () => {
    const judge = jury();
    const reading = Promise.withResolvers<undefined>();
    judge.beforeAsk.mockReturnValueOnce(reading.promise);
    const app = await mount(judge);
    openForm();
    typeQuestion();
    await sendForm();
    await signInAnother(app);
    reading.resolve(undefined);
    await settle();
    expect(judge.ask).not.toHaveBeenCalled();
    expect(loadQuestionDraft(draftKey)).toEqual({ body: TEXT, problemId: "1", subject: "" });
  });
});

describe("a refused mark and another tab", () => {
  it("does not remove a newer draft when its own question arrives", async () => {
    const judge = jury();
    const pending = Promise.withResolvers<undefined>();
    judge.ask.mockReturnValueOnce(pending.promise);
    await mount(judge);
    openForm();
    typeQuestion();
    refuse((value) => value.includes("unresolved"));
    await sendForm();
    expect(judge.ask).toHaveBeenCalledTimes(1);
    const newer = JSON.stringify({ body: "Новый вопрос", subject: "" });
    await change(newer);
    pending.resolve(undefined);
    await settle();
    expect(localStorage.getItem(draftKey)).toBe(newer);
    expect(loadQuestionDraft(draftKey).body).toBe("Новый вопрос");
    expect(isLeavingGuarded()).toBe(false);
  });

  it("sends nothing while an unmarked copy stays available to other tabs", async () => {
    const judge = jury();
    await mount(judge);
    openForm();
    typeQuestion();
    refuse((value) => value.includes("unresolved"));
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
      throw new Error("locked");
    });
    await sendForm();
    expect(judge.beforeAsk).not.toHaveBeenCalled();
    expect(judge.ask).not.toHaveBeenCalled();
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Браузер не дал сохранить черновик");
    expect(alert).toHaveTextContent("locked");
    expect(field("Вопрос")).toHaveValue(TEXT);
  });

  it("explains why a confirmed draft cannot be removed", async () => {
    save({ at: Date.now() });
    const app = await mount(jury(), { path: "questions" });
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
      throw new Error("locked");
    });
    fireEvent.click(recovery().getByRole("button", { name: "Вопрос есть" }));
    await settle();
    expect(renderedToasts(app.toasts)).toMatchObject([
      { title: "Браузер не дал обновить черновик", tone: "error" },
    ]);
    expect(renderedToasts(app.toasts)[0]?.detail).toContain("locked");
  });

  it("keeps the refused text while another tab is sending and shows it again later", async () => {
    await mount(jury());
    openForm();
    refuse(() => true);
    typeQuestion();
    vi.restoreAllMocks();
    await change(JSON.stringify({ body: "Чужой", subject: "", unresolved: { attempt: "other" } }));
    expect(field("Вопрос")).toHaveValue("Чужой");
    expect(field("Вопрос")).toBeDisabled();
    await change(null);
    expect(field("Вопрос")).toHaveValue(TEXT);
    expect(isLeavingGuarded()).toBe(true);
    fireEvent.change(field("Вопрос"), { target: { value: `${TEXT}!` } });
    expect(isLeavingGuarded()).toBe(false);
  });

  it("never overwrites or deletes a newer shared draft after a refused-mark conflict", async () => {
    // Order 1: another tab writes NEW (with its own active mark) during pre-send list reading.
    const first = jury();
    const reading = Promise.withResolvers<undefined>();
    first.beforeAsk.mockReturnValueOnce(reading.promise);
    await mount(first);
    openForm();
    typeQuestion();
    refuse((value) => value.includes("unresolved"));
    await sendForm();
    const newer = JSON.stringify({
      body: "Новый от B",
      subject: "",
      unresolved: { attempt: "tab-b" },
    });
    vi.restoreAllMocks();
    await change(newer);
    reading.resolve(undefined);
    await settle();
    expect(localStorage.getItem(draftKey)).toBe(newer);
    expect(first.ask).not.toHaveBeenCalled();

    // Order 2: another tab writes NEW after markSending, then A fails with unknown outcome and clears.
    cleanup();
    localStorage.clear();
    const second = jury();
    const pending = Promise.withResolvers<never>();
    second.ask.mockReturnValueOnce(pending.promise);
    await mount(second);
    openForm();
    typeQuestion();
    refuse((value) => value.includes("unresolved"));
    await sendForm();
    expect(second.ask).toHaveBeenCalledTimes(1);
    vi.restoreAllMocks();
    await change(newer);
    pending.reject(unknownOutcome());
    await settle();
    expect(localStorage.getItem(draftKey)).toBe(newer);
    const localAfterFail = loadQuestionDraft(draftKey);
    expect(localAfterFail.body).toBe(TEXT);
    expect(await didResolveQuestionDraft(draftKey, localAfterFail, "clear")).toBe(true);
    expect(localStorage.getItem(draftKey)).toBe(newer);
  });

  it("guards closing and popup return through the last queued extension write", async () => {
    const first = Promise.withResolvers<boolean>();
    const last = Promise.withResolvers<boolean>();
    const changeItem = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(last.promise);
    vi.stubGlobal("localStorage", { getItem: () => null, changeItem });
    try {
      editDraftItem(draftKey, "one");
      editDraftItem(draftKey, "two");
      expect(changeItem).toHaveBeenCalledTimes(2);
      expect(changeItem).toHaveBeenNthCalledWith(1, draftKey, "one", undefined);
      expect(changeItem).toHaveBeenNthCalledWith(2, draftKey, "two", undefined);
      await settle();
      expect(isLeavingGuarded()).toBe(true);
      first.resolve(true);
      await settle();
      expect(changeItem).toHaveBeenCalledTimes(2);
      expect(isLeavingGuarded()).toBe(true);
      last.resolve(true);
      await settle();
      expect(isLeavingGuarded()).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("serializes ordinary web edits through the same write lock as send reservation", async () => {
    const queue = new Map<string, Promise<void>>();
    const holdEdit = Promise.withResolvers<undefined>();
    let hasSeenFirstEdit = false;
    vi.stubGlobal("navigator", {
      clipboard: navigator.clipboard,
      onLine: navigator.onLine,
      userAgent: navigator.userAgent,
      locks: {
        request: async (name: string, fn: () => unknown) => {
          if (!hasSeenFirstEdit && name === `${draftKey}:write`) {
            hasSeenFirstEdit = true;
            await holdEdit.promise;
          }
          const prev = queue.get(name) ?? Promise.resolve();
          const done = Promise.withResolvers<undefined>();
          queue.set(name, done.promise);
          await prev;
          try {
            return await fn();
          } finally {
            done.resolve(undefined);
          }
        },
      },
    });
    try {
      await mount(jury());
      localStorage.setItem(draftKey, JSON.stringify({ body: "Старый", subject: "" }));
      const marked = JSON.stringify({
        body: TEXT,
        subject: "",
        unresolved: { attempt: "tab-a" },
      });
      editDraftItem(draftKey, JSON.stringify({ body: "Правка B", subject: "" }));
      expect(isLeavingGuarded()).toBe(true);
      // Tab A reserves the draft while Tab B's edit is waiting for the write lock.
      localStorage.setItem(draftKey, marked);
      holdEdit.resolve(undefined);
      await settle();
      expect(localStorage.getItem(draftKey)).toBe(marked);
      expect(loadQuestionDraft(draftKey).body).toBe(TEXT);
      expect(isLeavingGuarded()).toBe(true);
      // Once Tab A finishes sending and clears shared storage, Tab B restores its unsaved edit.
      localStorage.removeItem(draftKey);
      act(() => {
        globalThis.dispatchEvent(new StorageEvent("storage", { key: draftKey }));
      });
      await settle();
      expect(loadQuestionDraft(draftKey).body).toBe("Правка B");
      expect(isLeavingGuarded()).toBe(true);
      // Clear local draft so the test leaves global state clean.
      editDraftItem(draftKey, JSON.stringify({ body: "Правка B!", subject: "" }));
      await settle();
      expect(isLeavingGuarded()).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("keeps and restores a conflicted edit across extension background serialization", async () => {
    const stored = new Map<string, string>();
    const pending = Promise.withResolvers<boolean>();
    const changeItem = vi.fn().mockReturnValueOnce(pending.promise).mockResolvedValue(true);
    vi.stubGlobal("localStorage", {
      changeItem,
      getItem: (key: string) => stored.get(key) ?? null,
      removeItem: (key: string) => {
        stored.delete(key);
      },
      setItem: (key: string, value: string) => {
        stored.set(key, value);
      },
    });
    try {
      stored.set(draftKey, JSON.stringify({ body: "Старый", subject: "" }));
      editDraftItem(draftKey, JSON.stringify({ body: "Правка B", subject: "" }));
      expect(isLeavingGuarded()).toBe(true);
      const marked = JSON.stringify({ body: "Старый", subject: "", unresolved: { attempt: "a" } });
      stored.set(draftKey, marked);
      pending.resolve(false);
      await settle();
      expect(loadQuestionDraft(draftKey).body).toBe("Старый");
      expect(isLeavingGuarded()).toBe(true);
      // Foreign send succeeds and removes the shared mark -> Tab B's edit comes back.
      stored.delete(draftKey);
      expect(loadQuestionDraft(draftKey).body).toBe("Правка B");
      expect(isLeavingGuarded()).toBe(true);
      // Saving again clears the local guard.
      editDraftItem(draftKey, JSON.stringify({ body: "Правка B!", subject: "" }));
      await settle();
      expect(isLeavingGuarded()).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("limits on asking", () => {
  it("keeps the judge's pause when the form opens again", async () => {
    const judge = jury();
    judge.ask.mockRejectedValueOnce(
      providerError({ kind: "rateLimited", retryable: true }, null, {
        retryAt: Date.now() + 300_000,
        httpStatus: 429,
        uiDiagnostic: "Specific quota",
      }),
    );
    await mount(judge);
    openForm();
    typeQuestion();
    await sendForm();
    fireEvent.click(dialogButton("Закрыть"));
    await advance(500);
    openForm();
    expect(screen.getByRole("alert")).toHaveTextContent("HTTP 429, Specific quota");
    expect(dialogButton("Отправить")).toBeDisabled();
    fireEvent.keyDown(field("Вопрос"), { key: "Enter", ctrlKey: true });
    await settle();
    expect(judge.ask).toHaveBeenCalledTimes(1);
    await advance(300_000);
    expect(dialogButton("Отправить")).toBeEnabled();
  });

  it("shows a restored draft but does not send it once questions are closed", async () => {
    save({ at: Date.now() });
    const judge = jury([], false);
    await mount(judge, { path: "questions" });
    fireEvent.click(recovery().getByRole("button", { name: resumeLabel }));
    await settle();
    expect(field("Вопрос")).toHaveValue(TEXT);
    expect(dialogButton("Отправить")).toBeDisabled();
    expect(screen.getByText("Жюри сейчас не принимает вопросы")).toBeInTheDocument();
    fireEvent.keyDown(field("Вопрос"), { key: "Enter", ctrlKey: true });
    await settle();
    expect(judge.ask).not.toHaveBeenCalled();
    fireEvent.click(dialogButton("Закрыть"));
    await advance(500);
    expect(askButton()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Черновик вопроса" }));
    expect(field("Вопрос")).toHaveValue(TEXT);
  });
});

const save = (unresolved: object, part: Partial<Entry> = {}) => {
  localStorage.setItem(draftKey, JSON.stringify({ body: TEXT, ...part, unresolved }));
};

describe("checking a saved question against the list", () => {
  it("copies the saved reason, then resumes at the end of the exact text without sending", async () => {
    userEvent.setup();
    const write = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
    const judge = jury();
    const body = "Строка 1\n  Строка 2";
    const subject = "Про граф";
    const summary = "HTTP 502, Bad gateway";
    const sentAt = Date.now() - 12_000;
    save(
      { sentAt, at: Date.now(), failure: { hasResponse: true, summary } },
      {
        body,
        subject,
        problemId: problemId("2"),
      },
    );
    await mount(judge, { path: "questions" });
    expect(recovery().getByRole("heading", { level: 3 })).toHaveTextContent("BSum");
    expect(recovery().getByRole("time")).toHaveAttribute(
      "datetime",
      new Date(sentAt).toISOString(),
    );
    expect(recovery().getByText(subject)).toBeInTheDocument();
    expect(recovery().getByText(/Строка 1/u).textContent).toBe(body);
    expect(recovery().getByText(summary)).toHaveClass("font-mono");
    fireEvent.click(recovery().getByRole("button", { name: "Скопировать ошибку" }));
    await settle();
    expect(write).toHaveBeenCalledWith(summary);
    const resume = recovery().getByRole("button", { name: resumeLabel });
    resume.focus();
    fireEvent.click(resume);
    await settle();
    expect(screen.queryByText(recoveryTitle)).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(field("Вопрос")).toHaveValue(body);
    expect(field("Вопрос")).toHaveFocus();
    expect(field("Вопрос")).toHaveProperty("selectionStart", body.length);
    expect(field("Вопрос")).toHaveProperty("selectionEnd", body.length);
    expect(field("Тема")).toHaveValue(subject);
    expect(field("Задача")).toHaveValue("2");
    fireEvent.click(dialogButton("Закрыть"));
    await advance(200);
    expect(askButton()).toHaveFocus();
    expect(loadQuestionDraft(draftKey)).toEqual({ body, subject, problemId: "2" });
    expect(judge.ask).not.toHaveBeenCalled();
  });

  it.each([true, false])(
    "clears a confirmed draft and restores focus (canAsk=%s)",
    async (canAsk) => {
      save({ at: Date.now() });
      await mount(jury([], canAsk), { path: "questions" });
      expect(recovery().getByRole("heading", { level: 3 })).toHaveTextContent("Весь контест");
      expect(recovery().queryByRole("time")).toBeNull();
      fireEvent.click(recovery().getByRole("button", { name: "Вопрос есть" }));
      await settle();
      expect(localStorage.getItem(draftKey)).toBeNull();
      expect(screen.queryByText(recoveryTitle)).toBeNull();
      expect(canAsk ? askButton() : screen.getByRole("heading", { level: 1 })).toHaveFocus();
    },
  );

  it.each([resumeLabel, "Вопрос есть"])("does not overwrite a newer draft on %s", async (name) => {
    save({ at: Date.now() });
    await mount(jury(), { path: "questions" });
    save({ at: Date.now() }, { body: "Новый текст" });
    fireEvent.click(recovery().getByRole("button", { name }));
    await settle();
    expect(loadQuestionDraft(draftKey).body).toBe("Новый текст");
    expect(screen.queryByRole("dialog")).toBeNull();
    act(() => {
      globalThis.dispatchEvent(new StorageEvent("storage", { key: draftKey }));
    });
    await settle();
    expect(recovery().getByText("Новый текст")).toBeInTheDocument();
    localStorage.removeItem(draftKey);
    fireEvent.click(recovery().getByRole("button", { name }));
    await settle();
    expect(localStorage.getItem(draftKey)).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it.each([0, 4000])(
    "waits for a post-window list for interrupted sends (%i ms old)",
    async (age) => {
      save({ before: [], ...(age > 0 && { sentAt: Date.now() - age }) });
      const judge = jury();
      const pending = Promise.withResolvers<Awaited<ReturnType<typeof judge.list>>>();
      await mount(judge, { path: "questions" });
      const status = recovery().getByRole("status");
      expect(status).toHaveTextContent("Обновляем список");
      expect(recovery().queryByText(resumeLabel)).toBeNull();
      judge.list.mockReturnValueOnce(pending.promise);
      await advance(44_900 - age);
      expect(judge.list).toHaveBeenCalledTimes(1);
      await advance(200);
      expect(judge.list).toHaveBeenCalledTimes(2);
      expect(recovery().queryByText(resumeLabel)).toBeNull();
      pending.resolve({ canAsk: true, messages: [] });
      await settle();
      expect(recovery().getByRole("status")).toBe(status);
      expect(status).toHaveTextContent("Сравни его со списком ниже");
      expect(recovery().getByText(resumeLabel)).toBeInTheDocument();
    },
  );

  it("refreshes a stale list from another tab, waits for new texts and keeps decisions during polling", async () => {
    const judge = jury([ownQuestion("1")]);
    await mount(judge, { path: "questions" });
    const pending = Promise.withResolvers<never>();
    judge.entries.push(ownQuestion("2"));
    judge.read.mockReturnValueOnce(pending.promise);
    save({ before: ["1"], at: Date.now() });
    act(() => {
      globalThis.dispatchEvent(new StorageEvent("storage", { key: draftKey }));
    });
    await settle();
    expect(judge.list).toHaveBeenCalledTimes(2);
    expect(recovery().getByRole("status")).toHaveTextContent("Обновляем список");
    expect(recovery().queryByText(resumeLabel)).toBeNull();
    pending.reject(new Error("Cannot read"));
    await settle();
    expect(screen.getByRole("alert")).toHaveTextContent("Не удалось загрузить текст");
    const resume = recovery().getByText(resumeLabel);
    judge.list.mockReturnValueOnce(Promise.withResolvers<never>().promise);
    await advance(21_000);
    expect(judge.list).toHaveBeenCalledTimes(3);
    expect(resume).toBeInTheDocument();
  });

  it("hides recovery during a local send and keeps the original send time after failure", async () => {
    const judge = jury();
    const pending = Promise.withResolvers<never>();
    judge.ask.mockReturnValueOnce(pending.promise);
    await mount(judge, { path: "questions" });
    openForm();
    typeQuestion();
    await sendForm();
    const sentAt = loadQuestionDraft(draftKey).unresolved?.sentAt;
    expect(sentAt).toBeTypeOf("number");
    await advance(11_000);
    expect(screen.queryByText(recoveryTitle)).toBeNull();
    judge.entries.push(ownQuestion("2", { body: "Другой текст" }));
    pending.reject(unknownOutcome());
    await settle();
    fireEvent.click(dialogButton("Перейти в вопросы"));
    await advance(200);
    expect(loadQuestionDraft(draftKey).unresolved?.sentAt).toBe(sentAt);
    expect(recovery().getByText("Нет ответа сервера")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
    expect(askButton()).toBeNull();
  });

  it("keeps the form intact until the user can see the automatic success notice", async () => {
    const judge = jury();
    const app = await mount(judge, { path: "questions" });
    judge.ask.mockImplementationOnce(() => {
      judge.entries.push(ownQuestion("1"));
      return Promise.reject(unknownOutcome());
    });
    openForm();
    typeQuestion();
    await sendForm();
    await settle();
    expect(field("Вопрос")).toHaveValue(TEXT);
    expect(renderedToasts(app.toasts)).toHaveLength(0);
    fireEvent.click(dialogButton("Перейти в вопросы"));
    await advance(200);
    expect(renderedToasts(app.toasts)).toMatchObject([
      { title: "Вопрос отправлен", tone: "success" },
    ]);
    expect(localStorage.getItem(draftKey)).toBeNull();
    expect(askButton()).toHaveFocus();
  });

  it("announces automatic unlock once for legacy drafts with no error", async () => {
    save({ at: Date.now(), before: [] });
    const app = await mount(jury(), { path: "questions" });
    expect(renderedToasts(app.toasts)).toMatchObject([
      { title: "Вопрос не отправлен", tone: "error" },
    ]);
    expect(renderedToasts(app.toasts)[0]?.detail).toBeUndefined();
    expect(askButton()).toBeInTheDocument();
    expect(loadQuestionDraft(draftKey).unresolved).toBeUndefined();
  });

  it("does not take the same text under another subject for the lost question", async () => {
    const entry = ownQuestion("1", { subject: "Лимит памяти" });
    save({ at: Date.now(), before: [] }, { subject: "Лимит времени" });
    await mount(jury([entry]), { path: "questions" });
    expect(recovery().getByRole("button", { name: resumeLabel })).toBeInTheDocument();
  });

  it("removes the result of the check on sign-out", async () => {
    save({ at: Date.now(), before: [], failure: { hasResponse: true, summary: "HTTP 502" } });
    const app = await mount(jury(), { path: "questions" });
    expect(renderedToasts(app.toasts)).toHaveLength(1);
    await act(async () => {
      await app.logout(TEST_CONTEST_REF);
    });
    expect(renderedToasts(app.toasts)).toHaveLength(0);
  });

  it("waits 10 seconds after an incomplete lookup following a long POST and accepts a 9 s arrival", async () => {
    const judge = jury();
    const pending = Promise.withResolvers<never>();
    judge.ask.mockReturnValueOnce(pending.promise);
    const app = await mount(judge);
    openForm();
    typeQuestion();
    await sendForm();
    // Long POST (12 s) fails with early lookup failure.
    await advance(12_000);
    pending.reject(unknownOutcome());
    await settle();
    fireEvent.click(dialogButton("Перейти в вопросы"));
    await advance(200);
    // An empty list right after the loss must NOT unlock the draft yet.
    expect(recovery().getByRole("status")).toHaveTextContent("Обновляем список");
    expect(renderedToasts(app.toasts)).toHaveLength(0);
    // Question arrives 9 s after loss: exact match settles immediately.
    judge.entries.push(ownQuestion("7", { problemId: problemId("1") }));
    await advance(8800);
    await act(async () => {
      await app.queryClient.invalidateQueries();
    });
    await settle();
    expect(renderedToasts(app.toasts)).toMatchObject([
      { title: "Вопрос отправлен", tone: "success" },
    ]);
    expect(localStorage.getItem(draftKey)).toBeNull();
  });

  it.each(["missing", "denied"])(
    "uses a renewable lease without Web Locks and recovers after expiry (%s)",
    async (mode) => {
      const locks =
        mode === "missing"
          ? undefined
          : { request: vi.fn().mockRejectedValue(new Error("denied")) };
      vi.stubGlobal("navigator", { locks, onLine: true, userAgent: navigator.userAgent });
      try {
        // Simulate another live tab holding a renewable lease past the 45 s window.
        localStorage.setItem(
          `${draftKey}:lease:live`,
          JSON.stringify({ owner: "other-doc", expiresAt: Date.now() + 10_000 }),
        );
        save({ attempt: "live", before: [], sentAt: Date.now() - 50_000 });
        await mount(jury(), { path: "questions" });
        expect(recovery().queryByText(resumeLabel)).toBeNull();
        expect(await didResolveQuestionDraft(draftKey, loadQuestionDraft(draftKey), "resume")).toBe(
          false,
        );
        // Once the other tab stops renewing and its lease expires, recovery unblocks.
        await advance(12_000);
        await settle();
        expect(recovery().getByText(resumeLabel)).toBeInTheDocument();

        // Exact delivery confirmation is not blocked even while a foreign lease is live.
        cleanup();
        localStorage.setItem(
          `${draftKey}:lease:delivered`,
          JSON.stringify({ owner: "other-doc", expiresAt: Date.now() + 60_000 }),
        );
        save({ attempt: "delivered", before: [], sentAt: Date.now() - 5000 });
        const app = await mount(jury([ownQuestion("1")]), { path: "questions" });
        expect(renderedToasts(app.toasts)).toMatchObject([
          { title: "Вопрос отправлен", tone: "success" },
        ]);
        expect(localStorage.getItem(draftKey)).toBeNull();

        // Extension questionOwner still blocks while live and releases when dead.
        cleanup();
        const questionOwner = vi.fn().mockResolvedValue(true);
        const shared = localStorage;
        vi.stubGlobal("localStorage", {
          questionOwner,
          getItem: shared.getItem.bind(shared),
          removeItem: shared.removeItem.bind(shared),
          setItem: shared.setItem.bind(shared),
        });
        save({ attempt: "ext-live", before: [], sentAt: Date.now() - 50_000 });
        await mount(jury(), { path: "questions" });
        expect(questionOwner).toHaveBeenCalledWith("ext-live", "check");
        expect(recovery().queryByText(resumeLabel)).toBeNull();
        questionOwner.mockResolvedValue(false);
        await advance(2100);
        expect(recovery().getByText(resumeLabel)).toBeInTheDocument();

        // Acquiring a lock without Web Locks creates and clears a lease on release.
        vi.stubGlobal("localStorage", shared);
        const release = await acquireAttemptLock(draftKey, "own-lease");
        expect(localStorage.getItem(`${draftKey}:lease:own-lease`)).not.toBeNull();
        release();
        expect(localStorage.getItem(`${draftKey}:lease:own-lease`)).toBeNull();
      } finally {
        vi.unstubAllGlobals();
      }
    },
  );

  it("keeps manual release closed past 45 s while a sender tab still holds its attempt lock", async () => {
    const held = new Map<string, PromiseWithResolvers<undefined>>();
    vi.stubGlobal("navigator", {
      clipboard: navigator.clipboard,
      onLine: navigator.onLine,
      userAgent: navigator.userAgent,
      locks: {
        request: async (
          name: string,
          optsOrFn:
            | ((lock: null | object) => unknown)
            | { ifAvailable?: boolean; signal?: AbortSignal },
          maybeFn?: (lock: null | object) => unknown,
        ) => {
          const opts = typeof optsOrFn === "function" ? {} : optsOrFn;
          const fn = typeof optsOrFn === "function" ? optsOrFn : maybeFn;
          if (opts.ifAvailable === true) {
            return await fn?.(held.has(name) ? null : { name });
          }
          const active = held.get(name);
          if (active !== undefined) {
            await active.promise;
            opts.signal?.throwIfAborted();
          }
          return await fn?.({ name });
        },
      },
    });
    try {
      const liveGate = Promise.withResolvers<undefined>();
      held.set(`${draftKey}:attempt:live-1`, liveGate);
      const sentAt = Date.now() - 50_000;
      save({ attempt: "live-1", before: [], sentAt });
      await mount(jury(), { path: "questions" });
      expect(recovery().getByRole("status")).toHaveTextContent("Обновляем список");
      expect(recovery().queryByText(resumeLabel)).toBeNull();
      expect(await didResolveQuestionDraft(draftKey, loadQuestionDraft(draftKey), "resume")).toBe(
        false,
      );
      // Same 50 s age when the sender is gone: manual comparison opens immediately.
      cleanup();
      localStorage.clear();
      save({ attempt: "dead-1", before: [], sentAt });
      await mount(jury(), { path: "questions" });
      expect(recovery().getByText(resumeLabel)).toBeInTheDocument();
      // Releasing the live lock also lets the waiting screen open comparison.
      liveGate.resolve(undefined);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

const noticesOf = (app: ReturnType<typeof createContestApp>, ref: ContestRef) => (
  <ContestAppProvider app={app} router={adapter}>
    <MemoryRouter>
      <JuryNotices contestRef={ref} />
    </MemoryRouter>
  </ContestAppProvider>
);

describe("results of another contest", () => {
  it("neither shows a late result there nor keeps an earlier one", async () => {
    const app = createContestApp({ provider: createMockProvider(), instance: TEST_INSTANCE });
    const first = createMockSession();
    const other = createMockSession({ ref: { ...first.ref, contestId: "2402" } });
    app.setSession(first);
    app.setSession(other);
    const owner = {
      ref: first.ref,
      userId: first.user.id,
      epoch: app.getLogoutEpoch(first.ref),
    };
    const mounted = render(noticesOf(app, first.ref));
    act(() => {
      pushSessionToast(app, owner, { title: "Вопрос не отправлен" });
    });
    expect(renderedToasts(app.toasts)).toHaveLength(1);
    mounted.rerender(noticesOf(app, other.ref));
    expect(renderedToasts(app.toasts)).toHaveLength(0);
    act(() => {
      pushSessionToast(app, owner, { title: "Вопрос отправлен" });
    });
    expect(renderedToasts(app.toasts)).toHaveLength(0);
    // While in the catalog (no active contest scope), a late result does not linger onto another contest.
    mounted.unmount();
    await settle();
    act(() => {
      pushSessionToast(app, owner, { title: "Вопрос отправлен" });
    });
    expect(renderedToasts(app.toasts)).toHaveLength(0);
    await settle();
  });
});

describe("messages from the jury", () => {
  it("scopes identical message ids to the active server, path, contest and account", async () => {
    const app = createContestApp({ provider: createMockProvider(), instance: TEST_INSTANCE });
    const notice = (ref: ContestRef) => noticesOf(app, ref);
    const first = createMockSession();
    const firstJudge = jury();
    app.setSession({ ...first, clars: firstJudge });
    const mounted = render(notice(first.ref));
    await settle();
    firstJudge.entries.push(announcement);
    await advance(61_000);
    await settle();
    expect(renderedToasts(app.toasts).map((toast) => toast.detail)).toEqual(["Продление"]);
    const second = {
      ...first.ref,
      instance: { ...TEST_INSTANCE, origin: "https://second.invalid" },
    };
    const third = { ...second, instance: { ...second.instance, entryPath: "/another" } };
    const fourth = { ...third, contestId: "2402" };
    for (const [index, ref] of [second, third, fourth, fourth].entries()) {
      const subject = String(index);
      const user = index === 3 ? { ...TEST_USER, id: "second" } : TEST_USER;
      const judge = jury();
      act(() => {
        app.setSession({ ...createMockSession({ ref, user }), clars: judge });
      });
      mounted.rerender(notice(ref));
      await settle();
      expect(renderedToasts(app.toasts)).toHaveLength(0);
      judge.entries.push({ ...announcement, subject });
      await advance(61_000);
      await settle();
      expect(renderedToasts(app.toasts).map((toast) => toast.detail)).toEqual([subject]);
    }
  });

  it("disables retry for a rate-limited message and copies the displayed reason", async () => {
    userEvent.setup();
    const write = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
    const judge = jury([announcement]);
    judge.read.mockRejectedValueOnce(
      providerError({ kind: "rateLimited", retryable: true }, null, {
        httpStatus: 429,
        retryAt: Date.now() + 60_000,
      }),
    );
    await mount(judge, { path: "questions" });
    const alert = screen.getByRole("alert");
    expect(within(alert).getByRole("button", { name: /Повторить через/u })).toBeDisabled();
    fireEvent.click(within(alert).getByRole("button", { name: "Скопировать ошибку" }));
    await settle();
    const copied = write.mock.lastCall?.[0] ?? "";
    expect(copied).toContain("HTTP 429");
    expect(alert).toHaveTextContent(copied);
    expect(judge.read).toHaveBeenCalledTimes(1);
  });

  it.each(["logout", "logoutAll"] as const)("dismisses private notices on %s", async (action) => {
    const judge = jury();
    const app = await mount(judge);
    judge.entries.push(announcement);
    await advance(61_000);
    await settle();
    expect(renderedToasts(app.toasts)).toHaveLength(1);
    await act(async () => {
      if (action === "logout") {
        await app.logout(TEST_CONTEST_REF);
      } else {
        await app.logoutAll();
      }
    });
    expect(renderedToasts(app.toasts)).toHaveLength(0);
  });

  it("stays silent about messages that were unread before the page opened", async () => {
    const judge = jury([announcement, { ...announcement, id: "8" }]);
    const app = await mount(judge);
    expect(renderedToasts(app.toasts)).toHaveLength(0);
    expect(screen.getByRole("img", { name: "Непрочитанных: 2" })).toBeInTheDocument();
    judge.entries.unshift({ ...announcement, id: "10", subject: "Новое" });
    await advance(61_000);
    await settle();
    expect(renderedToasts(app.toasts)).toMatchObject([
      { title: "Объявление жюри", detail: "Новое" },
    ]);
  });

  it("says once that the first list has not loaded and leads to the reason", async () => {
    const judge = jury([announcement]);
    judge.list.mockRejectedValue(
      providerError({ kind: "forbidden", retryable: false }, null, {
        httpStatus: 403,
        uiDiagnostic: "jury paused",
      }),
    );
    const app = await mount(judge);
    await advance(120_000);
    expect(renderedToasts(app.toasts)).toHaveLength(1);
    expect(judge.list).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: /^Сообщения жюри не загрузились/u }));
    await settle();
    expect(screen.getByText(/jury paused/u)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Повторить/u })).toBeInTheDocument();
  });

  it("respects Retry-After when polling and refreshing an existing list", async () => {
    const judge = jury([ownQuestion("1")]);
    await mount(judge, { path: "questions" });
    judge.list.mockRejectedValueOnce(
      providerError({ kind: "rateLimited", retryable: true }, null, {
        httpStatus: 429,
        retryAt: Date.now() + 320_000,
      }),
    );
    await advance(20_000);
    await settle();
    const calls = judge.list.mock.calls.length;
    expect(screen.getByRole("button", { name: /Повторить через/u })).toBeDisabled();
    await advance(299_000);
    expect(judge.list).toHaveBeenCalledTimes(calls);
    await advance(2000);
    expect(judge.list).toHaveBeenCalledTimes(calls + 1);
  });

  it("bounds concurrent reads when the contest has a long history", async () => {
    const judge = jury(Array.from({ length: 30 }, (_, i) => ownQuestion(String(i))));
    const pending = Promise.withResolvers<never>();
    judge.read.mockReturnValue(pending.promise);
    await mount(judge, { path: "questions" });
    expect(judge.read).toHaveBeenCalledTimes(6);
    judge.entries.unshift(ownQuestion("30"), ownQuestion("31"));
    await advance(21_000);
    await settle();
    expect(judge.list).toHaveBeenCalledTimes(2);
    expect(judge.read).toHaveBeenCalledTimes(6);
    pending.reject(new Error("boom"));
    await settle();
    expect(judge.read.mock.calls.length).toBeGreaterThan(6);
  });

  it("tells about an answer within 20 seconds and opens it", async () => {
    const judge = jury([ownQuestion("1", { subject: "Ноль" })]);
    await mount(judge);
    judge.entries.splice(
      0,
      1,
      { id: "2", kind: "personal", isUnread: true, subject: "Ноль", body: "Да.", quote: TEXT },
      ownQuestion("1", { isAnswered: true, subject: "Ноль" }),
    );
    await advance(20_000);
    await settle();
    const notice = screen.getByRole("button", { name: /^Жюри ответило на вопрос/u });
    expect(notice).toHaveTextContent("Ноль");
    expect(screen.getByRole("img", { name: "Непрочитанных: 1" })).toBeInTheDocument();
    // Reading marks the message on the judge, so nothing is read before the section opens.
    expect(judge.read).not.toHaveBeenCalled();
    // It waits for the participant, and the next poll does not repeat it.
    await advance(130_000);
    await settle();
    expect(screen.getAllByRole("button", { name: /^Жюри ответило/u })).toHaveLength(1);
    fireEvent.click(notice);
    await settle();
    expect(screen.getByText("Ответ жюри")).toBeInTheDocument();
    expect(screen.getByText("Да.")).toBeInTheDocument();
    expect(screen.getAllByText(TEXT)).toHaveLength(1);
    expect(screen.getByText("Новое")).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: /Непрочитанных/u })).toBeNull();
  });

  it("lets a second visible window wait for the polling lock and signals only changes", async () => {
    const posts = vi.fn();
    class Channel extends EventTarget {
      readonly postMessage = posts;
      readonly close = vi.fn();
    }
    const waiting = Promise.withResolvers<undefined>();
    const request = vi.fn(async (_key: string, _options: unknown, claim: () => Promise<void>) => {
      await waiting.promise;
      await claim();
    });
    const descriptor = Object.getOwnPropertyDescriptor(navigator, "locks");
    Object.defineProperty(navigator, "locks", { configurable: true, value: { request } });
    vi.stubGlobal("BroadcastChannel", Channel);
    try {
      const judge = jury();
      await mount(judge);
      const initial = judge.list.mock.calls.length;
      await advance(61_000);
      expect(judge.list).toHaveBeenCalledTimes(initial);
      waiting.resolve(undefined);
      await settle();
      await advance(61_000);
      expect(judge.list).toHaveBeenCalledTimes(initial + 1);
      expect(posts).not.toHaveBeenCalled();
      judge.entries.push(announcement);
      await advance(61_000);
      await settle();
      expect(posts).toHaveBeenCalledExactlyOnceWith("changed");
    } finally {
      cleanup();
      vi.unstubAllGlobals();
      if (descriptor === undefined) {
        Reflect.deleteProperty(navigator, "locks");
      } else {
        Object.defineProperty(navigator, "locks", descriptor);
      }
    }
  });

  it("asks once a minute without open questions", async () => {
    const judge = jury([ownQuestion("1", { isAnswered: true })]);
    await mount(judge);
    const before = judge.list.mock.calls.length;
    await advance(50_000);
    expect(judge.list).toHaveBeenCalledTimes(before);
    await advance(11_000);
    expect(judge.list).toHaveBeenCalledTimes(before + 1);
  });

  it("shows only announcements where questions are off", async () => {
    const judge = jury([], false);
    await mount(judge);
    expect(askButton()).toBeNull();
    expect(tab(/Объявления/u)).toBeNull();
    judge.entries.push(announcement);
    await advance(61_000);
    await settle();
    expect(tab(/Объявления/u)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Объявление жюри/u }));
    await settle();
    expect(screen.getByRole("heading", { level: 1, name: "Объявления" })).toBeInTheDocument();
    expect(screen.getByText("Ещё 30 минут.")).toBeInTheDocument();
    expect(document.title).toContain("Объявления");
    expect(askButton()).toBeNull();
  });

  it("shows nothing where the contest has no messages at all", async () => {
    await mount(undefined);
    expect(askButton()).toBeNull();
    expect(tab(/Вопросы|Объявления/u)).toBeNull();
  });

  it("keeps the Questions tab reachable when the initial list load fails", async () => {
    const judge = jury();
    judge.list.mockRejectedValueOnce(
      providerError({ kind: "forbidden", retryable: false }, null, { httpStatus: 403 }),
    );
    await mount(judge);
    const questionsLink = tab(/Вопросы/u);
    expect(questionsLink).toBeInTheDocument();
    if (questionsLink !== null) {
      fireEvent.click(questionsLink);
    }
    await settle();
    expect(screen.getByRole("button", { name: "Повторить" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Повторить" }));
    await settle();
    expect(tab(/Вопросы|Объявления/u)).toBeNull();
  });

  it("blocks sending a saved draft whose problem is unavailable and excludes hidden variant problems", async () => {
    const judge = jury();
    localStorage.setItem(
      draftKey,
      JSON.stringify({ body: TEXT, subject: "", problemId: problemId("99") }),
    );
    await mount(judge, { path: "questions" });
    fireEvent.click(screen.getByRole("button", { name: "Задать вопрос" }));
    await settle();
    expect(field("Задача")).toHaveValue("99");
    expect(
      screen.getByRole("option", { name: "Задача недоступна — выбери другую" }),
    ).toBeDisabled();
    expect(dialogButton("Отправить")).toBeDisabled();
    fireEvent.keyDown(field("Вопрос"), { key: "Enter", ctrlKey: true });
    await settle();
    expect(judge.ask).not.toHaveBeenCalled();

    fireEvent.change(field("Задача"), { target: { value: "" } });
    expect(dialogButton("Отправить")).toBeEnabled();
    await sendForm();
    expect(judge.ask).toHaveBeenCalledWith({ body: TEXT, subject: "", problemId: undefined });
  });

  it("filters ask-form problem choices by assigned variant while keeping the open problem", async () => {
    const base = await contestWithDraft(
      () => Promise.reject(new Error("No submissions here")),
      () => Promise.resolve([]),
    );
    const judge = jury();
    const baseStatus = await base.status();
    const session: ContestSession = {
      ...base,
      status: () =>
        Promise.resolve({
          ...baseStatus,
          problems: [
            ...baseStatus.problems,
            { id: problemId("3"), shortName: "C", title: "Hidden Variant" },
          ],
        }),
      variant: {
        load: () => Promise.resolve([problemId("1")]),
      },
      clars: {
        ask: async (question, _signal, beforeSend) => {
          await beforeSend?.([]);
          await judge.ask(question);
        },
        hasSubject: true,
        list: judge.list,
        read: judge.read,
      },
    };
    const app = createContestApp({
      provider: createMockProvider({ login: () => Promise.resolve({ ...session }) }),
      instance: TEST_INSTANCE,
    });
    app.setSession(session);
    render(
      <ContestAppProvider app={app} router={adapter}>
        <MemoryRouter initialEntries={["/ejudge/contests/2401/problem/2"]}>
          <Routes>
            <Route
              element={<ProblemWorkspace />}
              path="/ejudge/contests/:contestId/problem/:problemId?"
            />
          </Routes>
        </MemoryRouter>
      </ContestAppProvider>,
    );
    await settle();
    openForm();
    // Problem 1 is in the assigned variant, problem 2 is kept because it is currently open.
    const options = within(field("Задача")).getAllByRole("option");
    expect(options.map((option) => option.getAttribute("value"))).toEqual(["", "1", "2"]);
  });

  it("keeps the problem of an announcement that has been read", async () => {
    const read = { ...announcement, isUnread: false, subject: "" };
    const judge = jury([
      { ...read, id: "1", body: "Исправили пример", problemId: problemId("2") },
      { ...read, id: "2", body: "Для всех" },
    ]);
    await mount(judge, { path: "questions" });
    expect(screen.getByText("Исправили пример").previousSibling).toHaveTextContent(/^B$/u);
    expect(screen.getByText("Для всех").previousSibling).toBeNull();
  });

  it("keeps the other messages when one text fails to load", async () => {
    const judge = jury([announcement, ownQuestion("1")]);
    judge.read.mockRejectedValueOnce(new Error("boom"));
    await mount(judge, { path: "questions" });
    await settle();
    expect(screen.getByText(TEXT)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Повторить/u }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    await settle();
    expect(screen.getByText("Ещё 30 минут.")).toBeInTheDocument();
  });

  it("stops polling after HTTP 404 and ignores cross-tab refreshes after permanent refusal", async () => {
    const channels: EventTarget[] = [];
    class Channel extends EventTarget {
      readonly postMessage = vi.fn();
      readonly close = vi.fn();
      constructor() {
        super();
        channels.push(this);
      }
    }
    vi.stubGlobal("BroadcastChannel", Channel);
    vi.stubGlobal("navigator", {
      clipboard: navigator.clipboard,
      onLine: navigator.onLine,
      userAgent: navigator.userAgent,
      locks: {
        request: async (_key: string, _opts: unknown, claim: () => Promise<void>) => {
          await claim();
        },
      },
    });
    try {
      const notFound = jury([announcement]);
      notFound.list.mockRejectedValue(
        providerError({ kind: "notFound", retryable: false }, null, { httpStatus: 404 }),
      );
      await mount(notFound);
      await advance(130_000);
      await settle();
      expect(notFound.list).toHaveBeenCalledTimes(1);

      cleanup();
      channels.length = 0;
      const forbidden = jury([announcement]);
      forbidden.list.mockRejectedValue(
        providerError({ kind: "forbidden", retryable: false }, null, { httpStatus: 403 }),
      );
      await mount(forbidden);
      expect(forbidden.list).toHaveBeenCalledTimes(1);
      for (const ch of channels) {
        ch.dispatchEvent(new MessageEvent("message", { data: "changed" }));
      }
      await settle();
      expect(forbidden.list).toHaveBeenCalledTimes(1);
    } finally {
      cleanup();
      vi.unstubAllGlobals();
    }
  });

  it("still tells about a new announcement when contest status fails to load", async () => {
    const app = createContestApp({ provider: createMockProvider(), instance: TEST_INSTANCE });
    const base = createMockSession();
    const judge = jury([announcement]);
    app.setSession({
      ...base,
      status: () => Promise.reject(new Error("status unavailable")),
      clars: judge,
    });
    render(noticesOf(app, base.ref));
    await settle();
    // Old announcement stays silent even without contest status.
    expect(renderedToasts(app.toasts)).toHaveLength(0);
    judge.entries.unshift({ ...announcement, id: "10", subject: "Срочное" });
    await advance(61_000);
    await settle();
    expect(renderedToasts(app.toasts)).toMatchObject([
      { title: "Объявление жюри", detail: "Срочное" },
    ]);
  });
});

const message = (entry: Entry): Message => ({ ...entry, ...summaryOf(entry), body: entry.body });

const reply = (id: string, part: Partial<Entry> = {}) =>
  message({ id, kind: "personal", body: "Да", quote: `${TEXT}\r\n`, ...part });

describe("threads", () => {
  it("puts every answer under its question and the latest thread first", () => {
    const threads = buildThreads([
      reply("12"),
      reply("10", { kind: "announcement" }),
      message(announcement),
      message(ownQuestion("8", { body: "Другой" })),
      message(ownQuestion("2", { isAnswered: true })),
    ]);
    expect(threads.map(({ answers, head }) => [head.id, answers.map(({ id }) => id)])).toEqual([
      ["2", ["10", "12"]],
      ["9", []],
      ["8", []],
    ]);
  });

  it("leaves an answer to somebody else alone", () => {
    const threads = buildThreads([
      reply("4", { kind: "announcement", problemId: problemId("2") }),
      reply("3", { kind: "announcement", subject: "Другая тема" }),
      message(ownQuestion("2")),
      reply("1", { kind: "announcement" }),
    ]);
    expect(threads.map(({ head }) => head.id)).toEqual(["4", "3", "2", "1"]);
  });
});
