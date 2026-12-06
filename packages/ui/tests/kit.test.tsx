import { QueryClient } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type JSX, useState } from "react";
import { describe, expect, it, vi } from "vitest";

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
  RunPageSkeleton,
  RunPanelSkeleton,
  RunsSkeleton,
  SHORTCUTS,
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
  useSession,
  VerdictChip,
  verdictInfo,
  VerdictText,
} from "@better-judge/ui";

import {
  createStubProvider,
  createStubRouter,
  createStubSession,
  TEST_CONTEST_REF,
  TEST_INSTANCE,
} from "./support/stub-provider.ts";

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

describe("ContestAppProvider and hooks", () => {
  it("subscribes to sessions, capabilities, connection and enforces retry: false on mutations", async () => {
    const user = userEvent.setup();
    const hostQueryClient = new QueryClient({
      defaultOptions: { mutations: { retry: 3 } },
    });
    const app = createContestApp({
      provider: createStubProvider(),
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
      <ContestAppProvider app={app} router={createStubRouter()}>
        <Probe />
      </ContestAppProvider>,
    );

    expect(screen.getByTestId("user")).toHaveTextContent("anon");
    expect(screen.getByTestId("standings")).toHaveTextContent("no");
    expect(screen.getByTestId("conn")).toHaveTextContent("online");

    act(() => {
      app.setSession(createStubSession({ withStandings: true }));
    });
    expect(screen.getByTestId("user")).toHaveTextContent("student1");
    expect(screen.getByTestId("standings")).toHaveTextContent("yes");

    await user.click(screen.getByRole("button", { name: "Отправить" }));
    expect(submitAttempt).toHaveBeenCalledTimes(1);

    app.dispose();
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
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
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
        <ReauthModal initialLogin="student1" onClose={onClose} onSubmit={onSubmit} open />
        <CaptchaModal
          onClose={onClose}
          open
          renderWidget={() => <div data-testid="host-captcha">Виджет капчи</div>}
        />
      </>,
    );

    expect(screen.getByTestId("host-captcha")).toBeInTheDocument();
    const passwordInput = screen.getByLabelText("Пароль");
    await user.type(passwordInput, "s3cr3t");
    await user.click(screen.getByRole("button", { name: "Войти" }));
    expect(onSubmit).toHaveBeenCalledWith({ login: "student1", password: "s3cr3t" });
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
          onDrag={() => undefined}
          onReset={onReset}
          onStep={onStep}
          orientation="vertical"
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
        <Kbd keys={SHORTCUTS.run} />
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
    fireEvent.keyDown(firstTab, { key: "ArrowRight" });
    expect(onTabChange).toHaveBeenCalledWith("b");

    const splitter = screen.getByRole("separator", { name: "Разделитель" });
    fireEvent.keyDown(splitter, { key: "ArrowRight" });
    fireEvent.keyDown(splitter, { key: "Home" });
    expect(onStep).toHaveBeenCalledWith(16);
    expect(onReset).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: "Показать пароль" }));
    expect(screen.getByLabelText("Секрет")).toHaveAttribute("type", "text");
  });
});
