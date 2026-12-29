import { QueryClient } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { type JSX, useRef, useState } from "react";
import { renderToString } from "react-dom/server";
import { compile } from "tailwindcss";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { providerError } from "@better-judge/contract";
import {
  BrandMark,
  BrandWordmark,
  Button,
  CaptchaModal,
  ContestAppProvider,
  ContestsSkeleton,
  createContestApp,
  DataCells,
  Empty,
  ErrorPanel,
  Field,
  Kbd,
  Modal,
  NotFound,
  PasswordInput,
  ReauthModal,
  type RouterLinkProps,
  RunPageSkeleton,
  RunPanelSkeleton,
  RunsSkeleton,
  Splitter,
  StandingsSkeleton,
  StatementSkeleton,
  Tabs,
  Tex,
  TextInput,
  Tip,
  Toaster,
  useCapabilities,
  useConnection,
  useContestMutation,
  useKeyboardShortcuts,
  useSession,
  VerdictChip,
  verdictInfo,
  VerdictText,
} from "@better-judge/ui";

import { loadKatex } from "../src/kit/display/katex-loader.ts";
import {
  createMockProvider,
  createMockRouter,
  createMockSession,
  TEST_CONTEST_REF,
  TEST_INSTANCE,
  TEST_USER,
} from "./support/mock-provider.ts";

beforeAll(async () => {
  await loadKatex();
});

const ShortcutProbe = (): JSX.Element => {
  const { shortcuts } = useKeyboardShortcuts();
  return <Kbd keys={shortcuts.run} />;
};

const ModalHarness = (): JSX.Element => {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button
        onClick={() => {
          setOpen(true);
        }}
        type="button"
      >
        Открыть
      </button>
      <Modal
        onClose={() => {
          setOpen(false);
        }}
        open={open}
        title="Диалог"
      >
        <input aria-label="Первое поле" />
        <button type="button">Готово</button>
      </Modal>
    </div>
  );
};

const captureRejection = async (promise: Promise<unknown> | undefined): Promise<unknown> => {
  try {
    await promise;
    return null;
  } catch (error) {
    return error;
  }
};

describe("ContestAppProvider and hooks", () => {
  it("subscribes to sessions, capabilities, and connection and prevents host mutation retries", async () => {
    const hostQueryClient = new QueryClient({
      defaultOptions: { mutations: { retry: 3, retryDelay: 1 } },
    });
    const app = createContestApp({
      provider: createMockProvider(),
      instance: TEST_INSTANCE,
      queryClient: hostQueryClient,
    });
    const submitAttempt = vi.fn((): Promise<void> => Promise.reject(new Error("boom")));

    const Probe = (): JSX.Element => {
      const session = useSession(TEST_CONTEST_REF);
      const caps = useCapabilities(TEST_CONTEST_REF);
      const connection = useConnection();
      const mutation = useContestMutation({ mutationFn: submitAttempt });
      return (
        <div>
          <span data-testid="user">{session?.user.login ?? "anon"}</span>
          <span data-testid="standings">{caps?.standings === true ? "yes" : "no"}</span>
          <span data-testid="conn">{connection}</span>
          <span data-testid="mutation">{mutation.status}</span>
          <button
            onClick={() => {
              mutation.mutate();
            }}
            type="button"
          >
            Отправить
          </button>
        </div>
      );
    };

    render(
      <ContestAppProvider app={app} router={createMockRouter()}>
        <Probe />
      </ContestAppProvider>,
    );

    expect(screen.getByTestId("user")).toHaveTextContent("anon");
    expect(screen.getByTestId("standings")).toHaveTextContent("no");
    expect(screen.getByTestId("conn")).toHaveTextContent("online");

    act(() => {
      app.setSession(createMockSession({ withStandings: true }));
    });
    expect(screen.getByTestId("user")).toHaveTextContent("student1");
    expect(screen.getByTestId("standings")).toHaveTextContent("yes");

    act(() => {
      app.connection.reportNetworkError(providerError({ kind: "offline", retryable: true }, null));
    });
    expect(screen.getByTestId("conn")).toHaveTextContent("reconnecting");
    act(() => {
      app.connection.reportSuccess();
    });
    expect(screen.getByTestId("conn")).toHaveTextContent("online");

    fireEvent.click(screen.getByRole("button", { name: "Отправить" }));
    // A retrying mutation stays pending through all configured attempts.
    await screen.findByText("error");
    expect(submitAttempt).toHaveBeenCalledTimes(1);

    act(() => {
      app.dispose();
    });
    expect(screen.getByTestId("user")).toHaveTextContent("anon");
    expect(screen.getByTestId("standings")).toHaveTextContent("no");
  });

  it("renders default ReauthModal automatically on active reauth prompt and wires submit and cancel", async () => {
    const user = userEvent.setup();
    const app = createContestApp({
      provider: createMockProvider(),
      instance: TEST_INSTANCE,
    });
    const expired = providerError({ kind: "sessionExpired", retryable: false }, null);

    render(
      <ContestAppProvider app={app} router={createMockRouter()}>
        <div>Контент</div>
      </ContestAppProvider>,
    );

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    let firstRequest: Promise<unknown> | undefined;
    act(() => {
      firstRequest = app.reauth.request({
        ref: TEST_CONTEST_REF,
        user: TEST_USER,
        error: expired,
      });
    });

    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByLabelText("Логин")).toHaveValue("student1");

    const login = screen.getByLabelText("Логин");
    await user.clear(login);
    await user.type(login, "bob");
    await user.type(screen.getByLabelText("Пароль"), "other-pass");
    await user.click(screen.getByRole("button", { name: "Войти" }));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Судья вернул сессию другого аккаунта или соревнования.",
    );
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    await user.clear(login);
    await user.type(login, TEST_USER.login);
    await user.type(screen.getByLabelText("Пароль"), "fresh-pass");
    await user.click(screen.getByRole("button", { name: "Войти" }));

    await expect(firstRequest).resolves.toMatchObject({ user: { login: "student1" } });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    let secondRequest: Promise<unknown> | undefined;
    act(() => {
      secondRequest = app.reauth.request({
        ref: TEST_CONTEST_REF,
        user: TEST_USER,
        error: expired,
      });
    });
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    const secondOutcome = captureRejection(secondRequest);
    await user.click(screen.getByRole("button", { name: "Закрыть" }));
    expect(await secondOutcome).toBe(expired);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    app.dispose();
  });

  it("shows failed credentials at both fields and accepts a reauth retry", async () => {
    const user = userEvent.setup();
    const app = createContestApp({ provider: createMockProvider(), instance: TEST_INSTANCE });
    render(
      <ContestAppProvider app={app} router={createMockRouter()}>
        Контент
      </ContestAppProvider>,
    );

    const expired = providerError({ kind: "sessionExpired", retryable: false }, null);
    let request: Promise<unknown> | undefined;
    act(() => {
      request = app.reauth.request({ ref: TEST_CONTEST_REF, user: TEST_USER, error: expired });
    });

    await user.type(screen.getByLabelText("Пароль"), "bad");
    await user.click(screen.getByRole("button", { name: "Войти" }));
    const message = "Неверный логин или пароль";
    expect(screen.getByRole("alert")).toHaveTextContent(message);
    expect(screen.getByLabelText("Логин")).toHaveAccessibleDescription(message);
    const password = screen.getByLabelText("Пароль");
    expect(password).toHaveAccessibleDescription(message);
    expect(password).toHaveValue("");

    await user.type(password, "corrected");
    await user.click(screen.getByRole("button", { name: "Войти" }));
    await expect(request).resolves.toMatchObject({ user: { login: "student1" } });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    app.dispose();
  });

  it("mounts a fresh empty password form when active reauth prompt switches users without closing", async () => {
    const user = userEvent.setup();
    const app = createContestApp({
      provider: createMockProvider(),
      instance: TEST_INSTANCE,
    });
    const expired = providerError({ kind: "sessionExpired", retryable: false }, null);
    const alice = { id: "u-alice", login: "alice", displayName: "Alice" };
    const bob = { id: "u-bob", login: "bob", displayName: "Bob" };

    render(
      <ContestAppProvider app={app} router={createMockRouter()}>
        <div>Контент</div>
      </ContestAppProvider>,
    );

    let aliceRequest: Promise<unknown> | undefined;
    act(() => {
      aliceRequest = app.reauth.request({
        ref: TEST_CONTEST_REF,
        user: alice,
        error: expired,
      });
    });
    const aliceOutcome = captureRejection(aliceRequest);

    expect(screen.getByLabelText("Логин")).toHaveValue("alice");
    await user.type(screen.getByLabelText("Пароль"), "alice-secret-password");
    expect(screen.getByRole("button", { name: "Войти" })).toBeEnabled();

    let bobRequest: Promise<unknown> | undefined;
    act(() => {
      bobRequest = app.reauth.request({
        ref: TEST_CONTEST_REF,
        user: bob,
        error: expired,
      });
    });
    const bobOutcome = captureRejection(bobRequest);

    expect(await aliceOutcome).toBe(expired);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByLabelText("Логин")).toHaveValue("bob");
    expect(screen.getByLabelText<HTMLInputElement>("Пароль").value).toBe("");
    expect(screen.getByRole("button", { name: "Войти" })).toBeDisabled();

    act(() => {
      app.reauth.cancel();
    });
    expect(await bobOutcome).toBe(expired);
    app.dispose();
  });
});

const collectNestedStrings = (
  value: unknown,
  strings: Set<string>,
  seen: WeakSet<object>,
): void => {
  if (typeof value === "string") {
    strings.add(value);
    return;
  }
  // The uncontrolled input's DOM value is allowed. Inspect the ref's contents only
  // if they are runtime data outside the DOM.
  if (value === null || typeof value !== "object" || value instanceof Node || seen.has(value)) {
    return;
  }
  seen.add(value);
  for (const nested of Object.values(value)) {
    collectNestedStrings(nested, strings, seen);
  }
};

const collectReactHookStrings = (element: Element): Set<string> => {
  const values = new Set<string>();
  const seen = new WeakSet<object>();
  const fiberEntry = Object.entries(element).find(([key]) => key.startsWith("__reactFiber$"));
  let fiber: unknown = fiberEntry?.[1];
  while (fiber !== null && typeof fiber === "object") {
    const record = fiber as Record<string, unknown>;
    let hook: unknown = record["memoizedState"];
    while (hook !== null && typeof hook === "object") {
      const hookRecord = hook as Record<string, unknown>;
      collectNestedStrings(hookRecord["memoizedState"], values, seen);
      hook = hookRecord["next"];
    }
    fiber = record["return"];
  }
  return values;
};

const NestedHookProbe = ({ value }: { readonly value: string }): JSX.Element => {
  useRef({ credentials: [value] });
  return <div data-testid="nested-hook" />;
};

describe("ReauthModal password hygiene", () => {
  it("detects strings held in nested React ref values", () => {
    render(<NestedHookProbe value="nested-secret" />);
    expect(collectReactHookStrings(screen.getByTestId("nested-hook"))).toContain("nested-secret");
  });

  it("clears the previous password if the host changes the initial login while open", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    const onClose = vi.fn();
    const { rerender } = render(
      <ReauthModal initialLogin="alice" onClose={onClose} onSubmit={onSubmit} open />,
    );
    const oldInput = screen.getByLabelText<HTMLInputElement>("Пароль");
    await user.type(oldInput, "alice-secret");
    await user.click(screen.getByRole("button", { name: "Показать пароль" }));

    rerender(<ReauthModal initialLogin="bob" onClose={onClose} onSubmit={onSubmit} open />);
    expect(screen.getByLabelText("Логин")).toHaveValue("bob");
    expect(screen.getByLabelText("Логин")).toHaveFocus();
    const password = screen.getByLabelText("Пароль");
    expect(password).toHaveValue("");
    expect(password).toHaveAttribute("type", "password");
    expect(oldInput.value).toBe("");
    expect(screen.getByRole("button", { name: "Войти" })).toBeDisabled();

    await user.type(password, "bob-secret");
    await user.click(screen.getByRole("button", { name: "Войти" }));
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith({ login: "bob", password: "bob-secret" });
  });

  it("keeps password out of React state and clears input.value on submit, close, and open=false", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    const onClose = vi.fn();

    const { rerender } = render(
      <ReauthModal initialLogin="student1" onClose={onClose} onSubmit={onSubmit} open />,
    );

    const passwordInput = screen.getByLabelText<HTMLInputElement>("Пароль");
    const enteredSecret = ["never", "in", "react", "state"].join("-");
    await user.type(passwordInput, enteredSecret);

    const hookStrings = collectReactHookStrings(passwordInput);
    expect(hookStrings).toContain("student1");
    expect(hookStrings).not.toContain(enteredSecret);

    await user.click(screen.getByRole("button", { name: "Войти" }));
    expect(onSubmit).toHaveBeenCalledWith({
      login: "student1",
      password: enteredSecret,
    });
    expect(passwordInput.value).toBe("");

    await user.type(passwordInput, "cleared-on-close");
    await user.click(screen.getByRole("button", { name: "Закрыть" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(passwordInput.value).toBe("");

    await user.type(passwordInput, "cleared-on-prop-close");
    rerender(
      <ReauthModal initialLogin="student1" onClose={onClose} onSubmit={onSubmit} open={false} />,
    );
    expect(passwordInput.value).toBe("");
  });
});

const place = (element: HTMLElement, top: number, bottom: number): void => {
  vi.spyOn(element, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, top, 1000, bottom - top),
  );
};

describe("Toaster", () => {
  it("places notices in the top-right corner without a tone stripe", () => {
    render(
      <Toaster
        items={[{ id: "error", title: "Ошибка", tone: "error" }]}
        onDismiss={() => undefined}
      />,
    );
    const toast = screen.getByRole("status");
    expect(toast.parentElement).toHaveClass(
      "inset-x-0",
      "px-4",
      "top-2.5",
      "items-end",
      "sm:left-auto",
    );
    expect(toast).toHaveClass("w-full", "sm:w-[360px]");
    expect(toast.querySelector(":scope > [aria-hidden]")).toBeNull();
  });

  it("stays below the header and the controls next to it", () => {
    const toaster = (
      <Toaster
        items={[{ id: "jury", title: "Жюри ответило на вопрос", tone: "info" }]}
        onDismiss={() => undefined}
      />
    );
    const { rerender } = render(
      <>
        <header data-site-header="">Шапка</header>
        <div data-toasts-below="">Панель</div>
        <div data-toasts-below="">Далеко внизу</div>
      </>,
    );
    place(screen.getByText("Шапка"), 0, 61);
    place(screen.getByText("Панель"), 69, 113);
    place(screen.getByText("Далеко внизу"), 700, 744);
    rerender(
      <>
        <header data-site-header="">Шапка</header>
        <div data-toasts-below="">Панель</div>
        <div data-toasts-below="">Далеко внизу</div>
        {toaster}
      </>,
    );
    expect(screen.getByRole("status").parentElement).toHaveStyle({ top: "123px" });
  });

  it("renders a link via router.Link when action.href is provided inside ContestAppProvider", async () => {
    const user = userEvent.setup();
    const onActionClick = vi.fn();
    const navigated: string[] = [];
    const baseRouter = createMockRouter("/ejudge");
    const router = {
      ...baseRouter,
      Link: ({ children, className, onClick, to }: RouterLinkProps): JSX.Element => (
        <a
          className={className}
          data-router-link=""
          href={to}
          onClick={(event) => {
            event.preventDefault();
            navigated.push(to);
            onClick?.();
          }}
        >
          {children}
        </a>
      ),
    };
    const app = createContestApp({
      provider: createMockProvider(),
      instance: TEST_INSTANCE,
    });

    render(
      <ContestAppProvider app={app} router={router}>
        {null}
      </ContestAppProvider>,
    );

    act(() => {
      app.toasts.push({
        title: "Посылка проверена",
        tone: "success",
        durationMs: 0,
        action: {
          label: "Открыть посылку",
          href: "/ejudge/contests/2401/runs/7",
          onClick: onActionClick,
        },
      });
    });

    const link = screen.getByRole("link", { name: "Открыть посылку" });
    expect(link).toHaveAttribute("href", "/ejudge/contests/2401/runs/7");
    expect(link).toHaveAttribute("data-router-link", "");
    expect(screen.queryByRole("button", { name: "Открыть посылку" })).not.toBeInTheDocument();

    await user.click(link);
    expect(navigated).toEqual(["/ejudge/contests/2401/runs/7"]);
    expect(onActionClick).toHaveBeenCalledTimes(1);

    app.dispose();
  });

  it("renders a native anchor when action.href is used in a standalone Toaster", () => {
    render(
      <Toaster
        items={[
          {
            id: "t-link",
            title: "Готово",
            tone: "info",
            durationMs: 0,
            action: { label: "Перейти", href: "/runs/9" },
          },
        ]}
        onDismiss={() => undefined}
      />,
    );

    const link = screen.getByRole("link", { name: "Перейти" });
    expect(link).toHaveAttribute("href", "/runs/9");
    expect(screen.queryByRole("button", { name: "Перейти" })).not.toBeInTheDocument();
  });
});

describe("Modal focus trap and Escape", () => {
  it("traps Tab focus inside the modal, dismisses on Escape, and restores trigger focus", async () => {
    const user = userEvent.setup();

    render(<ModalHarness />);
    const trigger = screen.getByRole("button", { name: "Открыть" });
    await user.click(trigger);

    const firstInput = screen.getByLabelText("Первое поле");
    const doneButton = screen.getByRole("button", { name: "Готово" });
    const closeButton = screen.getByRole("button", { name: "Закрыть" });

    expect(firstInput).toHaveFocus();

    // Tab cycles through dialog controls and wraps back inside the modal.
    await user.tab();
    expect(doneButton).toHaveFocus();
    await user.tab();
    expect(closeButton).toHaveFocus();
    await user.tab();
    expect(firstInput).toHaveFocus();

    // Shift+Tab wraps backwards to the last focusable element inside the modal.
    await user.tab({ shift: true });
    expect(closeButton).toHaveFocus();

    // Escape closes the modal and returns focus to the trigger button.
    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(trigger).toHaveFocus();
  });
});

describe("Kit components smoke tests", () => {
  it("renders presentational ReauthModal and CaptchaModal", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    const onClose = vi.fn();

    render(
      <>
        <ReauthModal
          error="Ошибка входа"
          initialLogin="student1"
          onClose={onClose}
          onSubmit={onSubmit}
          open
        />
        <CaptchaModal
          onClose={onClose}
          open
          renderWidget={() => <div data-testid="host-captcha">Виджет капчи</div>}
        />
      </>,
    );

    expect(screen.getByTestId("host-captcha")).toBeInTheDocument();
    const passwordInput = screen.getByLabelText("Пароль");
    expect(screen.getByLabelText("Логин")).toHaveAccessibleDescription("Ошибка входа");
    expect(passwordInput).toHaveAccessibleDescription("Ошибка входа");
    await user.type(passwordInput, "s3cr3t");
    await user.click(screen.getByRole("button", { name: "Показать пароль" }));
    await user.click(screen.getByRole("button", { name: "Войти" }));
    expect(onSubmit).toHaveBeenCalledWith({ login: "student1", password: "s3cr3t" });
    expect(passwordInput).toHaveValue("");
    expect(passwordInput).toHaveAttribute("type", "password");
    expect(screen.queryByRole("button", { name: "Показать пароль" })).not.toBeInTheDocument();
  });

  it("shows reveal controls for both controlled and uncontrolled numeric passwords", () => {
    render(
      <>
        <PasswordInput aria-label="Контролируемый" readOnly value={0} />
        <PasswordInput aria-label="Неконтролируемый" defaultValue={123} />
      </>,
    );
    expect(screen.getByLabelText("Контролируемый")).toHaveValue("0");
    expect(screen.getByLabelText("Неконтролируемый")).toHaveValue("123");
    expect(screen.getAllByRole("button", { name: "Показать пароль" })).toHaveLength(2);
  });

  it("hides a controlled password again after the host clears the value", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<PasswordInput aria-label="Секрет" readOnly value="first" />);
    const password = screen.getByLabelText("Секрет");
    await user.click(screen.getByRole("button", { name: "Показать пароль" }));
    expect(password).toHaveAttribute("type", "text");

    rerender(<PasswordInput aria-label="Секрет" readOnly value="" />);
    rerender(<PasswordInput aria-label="Секрет" readOnly value="second" />);
    expect(password).toHaveAttribute("type", "password");
  });

  it("leaves Home to the browser on a keyboard splitter without reset", () => {
    render(
      <Splitter
        ariaLabel="Разделитель"
        max={100}
        min={0}
        onDrag={vi.fn()}
        onStep={vi.fn()}
        orientation="vertical"
        value={50}
      />,
    );
    expect(fireEvent.keyDown(screen.getByRole("separator"), { key: "Home" })).toBe(true);
  });

  it("restores existing host body styles when splitter drag ends or unmounts", () => {
    const original = document.body.getAttribute("style");
    document.body.style.cursor = "crosshair";
    document.body.style.userSelect = "text";
    try {
      const { unmount } = render(
        <Splitter ariaLabel="Разделитель" onDrag={vi.fn()} orientation="vertical" />,
      );
      const splitter = screen.getByRole("separator", { name: "Разделитель" });
      expect(splitter).not.toHaveAttribute("tabindex");
      // jsdom models a single mouse pointer. Use it for both drags.
      const mouse = { button: 0, pointerId: 1, pointerType: "mouse" };
      fireEvent.pointerDown(splitter, mouse);
      expect(document.body.style.cursor).toBe("col-resize");
      expect(document.body.style.userSelect).toBe("none");
      fireEvent.pointerCancel(splitter, mouse);
      expect(document.body.style.cursor).toBe("crosshair");
      expect(document.body.style.userSelect).toBe("text");

      fireEvent.pointerDown(splitter, mouse);
      expect(document.body.style.cursor).toBe("col-resize");
      unmount();
      expect(document.body.style.cursor).toBe("crosshair");
      expect(document.body.style.userSelect).toBe("text");
    } finally {
      document.body.toggleAttribute("style", original !== null);
      if (original !== null) {
        document.body.setAttribute("style", original);
      }
    }
  });

  it("preserves display math delimiters when copying from inside KaTeX markup", () => {
    const { container } = render(<Tex>{"before $$x^2$$ after"}</Tex>);
    const math = container.querySelector(":scope .katex-html .mord");
    const selection = globalThis.getSelection();
    if (math === null || selection === null) {
      throw new Error("Missing math or selection");
    }
    const range = document.createRange();
    range.selectNode(math);
    selection.removeAllRanges();
    selection.addRange(range);
    expect(selection.isCollapsed).toBe(false);
    const setData = vi.fn();
    const event = Object.assign(new Event("copy", { cancelable: true }), {
      clipboardData: { setData },
    });

    try {
      document.dispatchEvent(event);
      expect(setData).toHaveBeenCalledWith("text/plain", "$$x^2$$");
      expect(event.defaultPrevented).toBe(true);
    } finally {
      selection.removeAllRanges();
    }
  });

  it("repositions the selected indicator when the tab label changes", () => {
    const onChange = vi.fn();
    const { container, rerender } = render(
      <Tabs onChange={onChange} tabs={[{ id: "a", label: "A" }]} value="a" />,
    );
    const tab = screen.getByRole("tab");
    vi.spyOn(tab, "offsetWidth", "get").mockReturnValue(120);

    rerender(<Tabs onChange={onChange} tabs={[{ id: "a", label: "Longer label" }]} value="a" />);
    expect(container.querySelector(":scope .bj-tind")).toHaveStyle({ width: "120px" });

    rerender(<Tabs onChange={onChange} tabs={[]} value="a" />);
    expect(container.querySelector(":scope .bj-tind")).toHaveStyle({ width: "0px" });
  });

  it("keeps copy success and alerts with the actual redacted rejection", async () => {
    const user = userEvent.setup();
    const alert = vi.spyOn(globalThis, "alert").mockImplementation(() => undefined);
    const writeText = vi.spyOn(navigator.clipboard, "writeText");
    writeText
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(
        new DOMException("System denied clipboard write. SID=test-session", "NotAllowedError"),
      );
    render(<ErrorPanel detail="details" summary="summary" title="Ошибка" />);

    await user.click(screen.getByRole("button", { name: "Скопировать ошибку" }));
    expect(writeText).toHaveBeenCalledWith("summary\n\ndetails");
    expect(screen.getByRole("status")).toHaveTextContent("Скопировано");

    await user.click(screen.getByRole("button", { name: "Скопировано" }));
    expect(alert).toHaveBeenCalledExactlyOnceWith(
      "Не удалось скопировать\n\nNotAllowedError: System denied clipboard write. SID=[скрыто]",
    );
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Скопировать ошибку" })).toHaveFocus();
  });

  it("selects the exact existing error text after the alert in the sign-in dialog", async () => {
    const user = userEvent.setup();
    const alert = vi.spyOn(globalThis, "alert").mockImplementation(() => undefined);
    const onClose = vi.fn();
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValueOnce(
      "Clipboard locked by another app",
    );
    render(<ReauthModal error="Запрос прерван" onClose={onClose} onSubmit={vi.fn()} open />);

    const copy = screen.getByRole("button", { name: "Скопировать ошибку" });
    await user.click(copy);
    expect(alert).toHaveBeenCalledExactlyOnceWith(
      "Не удалось скопировать\n\nClipboard locked by another app",
    );
    expect(document.getSelection()?.toString()).toBe("Запрос прерван");
    expect(onClose).not.toHaveBeenCalled();
    expect(copy).toHaveFocus();
  });

  it("uses distinct React keys when a shortcut repeats a label", () => {
    const report = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      render(<Kbd keys={["A", "A"]} />);
      expect(screen.getAllByText("A")).toHaveLength(2);
      expect(report).not.toHaveBeenCalled();
    } finally {
      report.mockRestore();
    }
  });

  it("shows preview text and waits for both full streams before coloring differences", () => {
    const { container, rerender } = render(
      <DataCells
        data={{ input: "", expected: "complete", got: "comp", isComparisonIncomplete: true }}
      />,
    );
    expect(screen.getByText("comp")).toBeVisible();
    expect(screen.getByText("complete")).toBeVisible();
    expect(container.querySelector(":scope .bj-tone-ok-text, :scope .bj-tone-bad-text")).toBeNull();

    rerender(<DataCells data={{ input: "", expected: "complete", got: "" }} />);
    expect(container.querySelector(":scope .bj-tone-bad-text")).toHaveTextContent("<пусто>");
  });

  it("shows a grey placeholder for an empty input", () => {
    render(<DataCells data={{ input: "", got: "5" }} />);
    expect(screen.getByText("<пусто>")).toHaveClass("text-muted");
  });

  it("keeps the prototype loading layouts for the contest and run tables", () => {
    render(
      <>
        <ContestsSkeleton />
        <RunsSkeleton />
      </>,
    );
    const contests = screen.getByRole("status", { name: "Загрузка контестов" });
    const section = contests.querySelector(":scope > section");
    expect(section).toHaveAttribute("aria-hidden", "true");
    expect(section?.querySelectorAll(":scope > div.border-b")).toHaveLength(5);
    expect(section?.querySelectorAll(":scope > div.bj-row.pointer-events-none")).toHaveLength(4);
    expect(section?.querySelector(":scope > div.hidden")?.children).toHaveLength(5);
    expect(contests.textContent).toBe("");
    const taskBars = [...contests.querySelectorAll("[data-bj-task-skeleton]")];
    expect(taskBars).toHaveLength(4);
    for (const tasks of taskBars) {
      expect(tasks.childElementCount).toBe(1);
      expect(tasks.nextElementSibling).toHaveAttribute("data-bj-result-skeleton");
    }

    const runs = screen.getByRole("status", { name: "Загрузка посылок" });
    const runTracks = "md:grid-cols-[56px_176px_minmax(0,1fr)_248px_72px_84px]";
    expect(runs.querySelector(":scope > div:nth-child(2)")).toHaveClass("hidden", "md:grid");
    expect(runs.querySelector(":scope > div:nth-child(3)")).toHaveClass(
      runTracks,
      "grid-cols-[44px_minmax(0,1fr)_auto]",
    );
  });

  it("hydrates a neutral shortcut and then renders the Apple shortcut", () => {
    const agent = vi.spyOn(navigator, "userAgent", "get").mockReturnValue("iPhone");
    const container = document.createElement("div");
    document.body.append(container);
    try {
      container.innerHTML = renderToString(<ShortcutProbe />);
      expect(container.firstElementChild).toHaveAttribute("aria-label", "Ctrl+Enter");
      const onRecoverableError = vi.fn();

      render(<ShortcutProbe />, { container, hydrate: true, onRecoverableError });
      expect(container.firstElementChild).toHaveAttribute("aria-label", "⌘↩");
      expect(onRecoverableError).not.toHaveBeenCalled();
    } finally {
      agent.mockRestore();
    }
  });

  it("uses the supplied focusable tooltip trigger as the only tab stop", async () => {
    const user = userEvent.setup();
    render(
      <>
        <Tip
          label="Подсказка"
          renderTrigger={(props) => (
            <button type="button" {...props}>
              Действие
            </button>
          )}
        />
        <button type="button">Дальше</button>
      </>,
    );
    await user.tab();
    const button = screen.getByRole("button", { name: "Действие" });
    expect(button).toHaveFocus();
    expect(button).toHaveAccessibleDescription("Подсказка");
    expect(screen.getByRole("tooltip")).toBeVisible();

    await user.tab();
    expect(screen.getByRole("button", { name: "Дальше" })).toHaveFocus();
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });

  it("keeps a clicked tooltip open across pointer re-entry", () => {
    const { container } = render(<Tip label="Подсказка">Цель</Tip>);
    const trigger = container.firstElementChild;
    if (trigger === null) {
      throw new TypeError("Missing tooltip trigger");
    }

    fireEvent.click(trigger);
    fireEvent.pointerOut(trigger, { pointerType: "mouse" });
    fireEvent.pointerOver(trigger, { pointerType: "mouse" });
    fireEvent.pointerOut(trigger, { pointerType: "mouse" });
    expect(screen.getByRole("tooltip")).toBeVisible();

    fireEvent.click(trigger);
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });

  it("repositions an open tooltip on viewport movement and hides it on Escape", () => {
    const { container } = render(
      <Tip label="Подсказка">
        <span>Цель</span>
      </Tip>,
    );
    const root = document.documentElement;
    const clientWidth = vi.spyOn(root, "clientWidth", "get").mockReturnValue(400);
    const clientHeight = vi.spyOn(root, "clientHeight", "get").mockReturnValue(300);
    const trigger = container.firstElementChild;
    if (!(trigger instanceof HTMLElement)) {
      throw new TypeError("Missing tooltip trigger");
    }
    const tooltip = screen.getByRole("tooltip", { hidden: true });
    const bounds = vi
      .spyOn(trigger, "getBoundingClientRect")
      .mockReturnValue(new DOMRect(100, 270, 40, 20));
    vi.spyOn(tooltip, "offsetHeight", "get").mockReturnValue(24);
    try {
      fireEvent.focus(trigger);
      expect(screen.getByRole("tooltip")).toHaveStyle({ top: "238px" });

      bounds.mockReturnValue(new DOMRect(100, 50, 40, 20));
      fireEvent.scroll(container);
      expect(screen.getByRole("tooltip")).toHaveStyle({ top: "78px" });

      bounds.mockReturnValue(new DOMRect(100, 20, 40, 20));
      fireEvent.resize(globalThis.window);
      expect(screen.getByRole("tooltip")).toHaveStyle({ top: "48px" });
      fireEvent.keyDown(document, { key: "Escape" });
      expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    } finally {
      clientWidth.mockRestore();
      clientHeight.mockRestore();
    }
  });

  it("renders forms, tabs, splitter, toasts, KaTeX, verdicts, and skeletons", async () => {
    const user = userEvent.setup();
    const onTabChange = vi.fn();
    const onStep = vi.fn();
    const onReset = vi.fn();
    const onDismiss = vi.fn();

    render(
      <div>
        <BrandMark />
        <BrandWordmark />
        <Button loading variant="primary">
          Сохранить
        </Button>
        <Field error="Ошибка поля" id="demo-input" label="Логин">
          <TextInput id="demo-input" invalid />
        </Field>
        <PasswordInput aria-label="Секрет" onChange={() => undefined} value="abcd" />
        <Tabs
          onChange={onTabChange}
          tabs={[
            { id: "a", label: "Условие" },
            { id: "b", label: "Посылки" },
          ]}
          value="a"
        />
        <Splitter
          ariaLabel="Разделитель"
          max={500}
          min={100}
          onDrag={() => undefined}
          onReset={onReset}
          onStep={onStep}
          orientation="vertical"
          value={300}
        />
        <Toaster
          items={[
            { id: "t1", title: "Готово", detail: "Посылка 1", tone: "success", durationMs: 0 },
          ]}
          onDismiss={onDismiss}
        />
        <Tex>{"Сумма $a + b$ и $$c^2$$ в `main`"}</Tex>
        <VerdictChip verdict={{ kind: "OK" }} />
        <VerdictChip verdict={{ kind: "unknown", code: 42 }} />
        <VerdictText verdict={{ kind: "WA" }}>Wrong answer</VerdictText>
        <DataCells data={{ input: "1 2", expected: "3", got: "4" }} />
        <ShortcutProbe />
        <Tip label="Подсказка">
          <button disabled type="button">
            Недоступно
          </button>
        </Tip>
        <Empty title="Пусто" />
        <NotFound note="Нет такой страницы" title="Не найдено" />
        <ErrorPanel detail="at line 1" summary="timeout (5000 ms)" title="Сбой загрузки" />
        <ContestsSkeleton />
        <RunsSkeleton />
        <RunPageSkeleton />
        <StandingsSkeleton />
        <StatementSkeleton />
        <RunPanelSkeleton />
      </div>,
    );

    expect(verdictInfo({ kind: "unknown", code: 42 }).code).toBe("#42");
    expect(screen.getByText("OK")).toBeInTheDocument();
    expect(screen.getByText("#42")).toBeInTheDocument();
    expect(screen.getByText("main")).toBeInTheDocument();
    expect(document.querySelector(".katex")).not.toBeNull();

    const firstTab = screen.getByRole("tab", { name: "Условие" });
    firstTab.focus();
    expect(fireEvent.keyDown(firstTab, { key: "ArrowRight" })).toBe(false);
    expect(onTabChange).toHaveBeenCalledWith("b");

    const splitter = screen.getByRole("separator", { name: "Разделитель" });
    expect(splitter).toHaveAttribute("aria-valuenow", "300");
    expect(splitter).toHaveAttribute("tabindex", "0");
    fireEvent.keyDown(splitter, { key: "ArrowRight" });
    fireEvent.keyDown(splitter, { key: "Home" });
    expect(onStep).toHaveBeenCalledWith(16);
    expect(onReset).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: "Показать пароль" }));
    expect(screen.getByLabelText("Секрет")).toHaveAttribute("type", "text");
  });
});

const TAILWIND_LAYER_ENTRY = [
  "@layer theme, base, components, utilities;",
  "@layer utilities {",
  "  @tailwind utilities;",
  "}",
].join("\n");

const uiRequire = createRequire(import.meta.url);

const readTestCss = (target: string): string =>
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- test-only helper reading static package stylesheets
  readFileSync(target, "utf8");

const TOKENS_CSS = readTestCss(uiRequire.resolve("../src/tokens.example.css"));
const SOURCE_CSS = readTestCss(uiRequire.resolve("../src/source.css"));
const KATEX_CSS = readTestCss(uiRequire.resolve("katex/dist/katex.min.css"));

const STYLESHEET_SOURCES: Readonly<Record<string, string>> = {
  tailwindcss: TAILWIND_LAYER_ENTRY,
  "katex/dist/katex.min.css": KATEX_CSS,
};

const compileUiStylesheet = async (
  candidates: readonly string[],
  sourceCss = SOURCE_CSS,
): Promise<string> => {
  const compiler = await compile(TOKENS_CSS, {
    base: "/virtual/packages/ui/src",
    loadStylesheet: (id) => {
      const content = id === "./source.css" ? sourceCss : STYLESHEET_SOURCES[id];
      if (content === undefined) {
        return Promise.reject(new Error(`Unexpected stylesheet import in test: ${id}`));
      }
      return Promise.resolve({
        path: `/virtual/${id}`,
        base: "/virtual/packages/ui/src",
        content,
      });
    },
  });
  return compiler.build([...candidates]);
};

const withInjectedStyle = (css: string, run: () => void): void => {
  const style = document.createElement("style");
  style.textContent = css;
  document.head.append(style);
  try {
    run();
  } finally {
    style.remove();
  }
};

describe("CSS cascade for KaTeX and button hover states", () => {
  it("anchors the hit target without overriding explicit positioning utilities", async () => {
    const css = await compileUiStylesheet(["hit-44", "absolute"]);
    render(
      <>
        <button className="hit-44" type="button">
          Обычная
        </button>
        <button className="hit-44 absolute" type="button">
          Абсолютная
        </button>
      </>,
    );
    withInjectedStyle(css, () => {
      expect(screen.getByRole("button", { name: "Обычная" })).toHaveStyle({ position: "relative" });
      expect(screen.getByRole("button", { name: "Абсолютная" })).toHaveStyle({
        position: "absolute",
      });
    });
  });

  it("resets .katex-display margin to 0 inside Tex for both layered and unlayered KaTeX imports", async () => {
    expect(SOURCE_CSS).toContain('@import "katex/dist/katex.min.css" layer(base);');
    expect(KATEX_CSS).toContain(".katex-display{display:block;margin:1em 0");

    const layeredCss = await compileUiStylesheet(["math-display"]);
    const unlayeredSource = SOURCE_CSS.replace(
      '@import "katex/dist/katex.min.css" layer(base);',
      '@import "katex/dist/katex.min.css";',
    );
    const unlayeredCss = await compileUiStylesheet(["math-display"], unlayeredSource);
    expect(layeredCss).toContain(".katex-display");
    expect(layeredCss).toContain(".math-display .katex-display");

    render(<Tex>{"$$c^2 = a^2 + b^2$$"}</Tex>);
    const katexDisplay = document.querySelector<HTMLElement>(".math-display .katex-display");
    expect(katexDisplay).not.toBeNull();
    if (katexDisplay === null) {
      return;
    }

    // Verify bare KaTeX CSS on its own sets non-zero margin, proving our cascade override is what resets it.
    withInjectedStyle(KATEX_CSS, () => {
      expect(globalThis.getComputedStyle(katexDisplay).margin).not.toBe("0px");
    });
    withInjectedStyle(layeredCss, () => {
      expect(globalThis.getComputedStyle(katexDisplay).margin).toBe("0px");
    });
    withInjectedStyle(unlayeredCss, () => {
      expect(globalThis.getComputedStyle(katexDisplay).margin).toBe("0px");
    });
  });

  it("lets Button hover background and color utilities beat resting utility classes", async () => {
    render(
      <div>
        <Button variant="primary">Отправить</Button>
        <Button disabled variant="primary">
          Недоступно
        </Button>
        <Button variant="secondary">Отмена</Button>
        <Button variant="ghost">Скрыть</Button>
      </div>,
    );

    const primary = screen.getByRole("button", { name: "Отправить" });
    const primaryDisabled = screen.getByRole("button", { name: "Недоступно" });
    const secondary = screen.getByRole("button", { name: "Отмена" });
    const ghost = screen.getByRole("button", { name: "Скрыть" });

    const candidates = new Set<string>();
    for (const button of [primary, primaryDisabled, secondary, ghost]) {
      for (const token of button.classList) {
        candidates.add(token);
      }
    }

    const compiledCss = await compileUiStylesheet([...candidates]);
    expect(compiledCss).toContain(".bg-ink");
    expect(compiledCss).toContain("bg-ink-hover");
    expect(compiledCss).not.toContain(".bj-prim");
    expect(compiledCss).not.toContain(".bj-hov");
    expect(compiledCss).not.toContain(".bj-quiet");

    // Emulate pointer hover in jsdom while preserving the exact @layer ordering produced by Tailwind.
    // Concrete RGB token overrides let jsdom resolve var(--*) since cssstyle does not compute oklch().
    const jsdomTokenColors =
      ":root { --ink: #111111; --ink-hover: #333333; --paper: #fafafa; --card: #ffffff; --wash: #eeeeee; --muted: #666666; }";
    const hoverTestableCss = `${compiledCss
      .replaceAll("@media (hover: hover)", "@media all")
      .replaceAll(
        ":not(:disabled):hover",
        ":not(:disabled)[data-test-hover]",
      )}\n${jsdomTokenColors}`;

    withInjectedStyle(hoverTestableCss, () => {
      expect(globalThis.getComputedStyle(primary).backgroundColor).toBe("rgb(17, 17, 17)");
      primary.dataset["testHover"] = "";
      expect(globalThis.getComputedStyle(primary).backgroundColor).toBe("rgb(51, 51, 51)");

      expect(globalThis.getComputedStyle(primaryDisabled).backgroundColor).toBe(
        "rgb(238, 238, 238)",
      );
      primaryDisabled.dataset["testHover"] = "";
      expect(globalThis.getComputedStyle(primaryDisabled).backgroundColor).toBe(
        "rgb(238, 238, 238)",
      );

      expect(globalThis.getComputedStyle(secondary).backgroundColor).toBe("rgb(255, 255, 255)");
      secondary.dataset["testHover"] = "";
      expect(globalThis.getComputedStyle(secondary).backgroundColor).toBe("rgb(238, 238, 238)");

      const ghostRestBg = globalThis.getComputedStyle(ghost).backgroundColor;
      expect(globalThis.getComputedStyle(ghost).color).toBe("rgb(102, 102, 102)");
      ghost.dataset["testHover"] = "";
      const ghostHoverStyle = globalThis.getComputedStyle(ghost);
      expect(ghostHoverStyle.backgroundColor).toBe("rgb(238, 238, 238)");
      expect(ghostHoverStyle.backgroundColor).not.toBe(ghostRestBg);
      expect(ghostHoverStyle.color).toBe("rgb(17, 17, 17)");
    });
  });
});

it("updates capability subscribers without replacing the session or churning snapshots", async () => {
  const app = createContestApp({ provider: createMockProvider(), instance: TEST_INSTANCE });
  let isAvailable = false;
  const session = createMockSession();
  Object.defineProperty(session, "runTest", { get: () => (isAvailable ? vi.fn() : undefined) });
  app.setSession(session);
  const Probe = () => (
    <span>{useCapabilities(TEST_CONTEST_REF)?.runTest === true ? "visible" : "hidden"}</span>
  );
  render(
    <ContestAppProvider app={app} router={createMockRouter()}>
      <Probe />
    </ContestAppProvider>,
  );
  const snapshot = app.getCapabilities(TEST_CONTEST_REF);
  const version = app.getSessionVersion(TEST_CONTEST_REF);
  expect(app.getCapabilities(TEST_CONTEST_REF)).toBe(snapshot);
  expect(screen.getByText("hidden")).toBeInTheDocument();
  await act(async () => {
    await app.runWithSession(TEST_CONTEST_REF, () => {
      isAvailable = true;
      expect(app.getCapabilities(TEST_CONTEST_REF)?.runTest).toBe(true);
      return Promise.resolve();
    });
  });
  expect(screen.getByText("visible")).toBeInTheDocument();
  expect(app.getSessionVersion(TEST_CONTEST_REF)).toBe(version);
  expect(app.getCapabilities(TEST_CONTEST_REF)).not.toBe(snapshot);
  isAvailable = false;
  expect(app.getCapabilities(TEST_CONTEST_REF)?.runTest).toBe(false);
  act(() => {
    app.dispose();
  });
});

it.each([
  [
    "forbidden",
    "PASSWORD_CHANGE_REQUIRED",
    "Смените пароль на сайте eJudge, затем вернитесь в Better Judge.",
  ],
  ["invalidCredentials", "ERR_PERMISSION_DENIED", "Сервер не принял логин или пароль"],
] as const)(
  "displays provider instructions for %s on reauthentication",
  async (kind, reason, userMessage) => {
    const failure = providerError({ kind, retryable: false }, "sensitive", {
      reason,
      notice: kind === "forbidden" ? "changePassword" : "loginDenied",
    });
    const app = createContestApp({
      provider: createMockProvider({ login: () => Promise.reject(failure) }),
      instance: TEST_INSTANCE,
    });
    render(
      <ContestAppProvider app={app} router={createMockRouter()}>
        Контент
      </ContestAppProvider>,
    );
    let outcome: Promise<unknown> | undefined;
    act(() => {
      outcome = captureRejection(
        app.reauth.request({
          ref: TEST_CONTEST_REF,
          error: providerError({ kind: "sessionExpired", retryable: false }, null),
        }),
      );
    });
    await act(async () => {
      await app.reauth.submit({ login: "student", password: "example" });
    });
    expect(app.reauth.getPrompt()?.error).toMatchObject({
      notice: kind === "forbidden" ? "changePassword" : "loginDenied",
      detail: reason,
    });
    expect(screen.getByRole("alert")).toHaveTextContent(userMessage);
    expect(screen.queryByText("sensitive")).not.toBeInTheDocument();
    act(() => {
      app.dispose();
    });
    await outcome;
  },
);
