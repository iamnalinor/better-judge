import { onlineManager } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type JSX, useState } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  type AccountSession,
  type ContestProvider,
  type ContestSession,
  type CredentialStore,
  type Logger,
  problemId,
  providerError,
  providerFailureForUi,
} from "@better-judge/contract";
import { ContestAppProvider, createContestApp } from "@better-judge/ui";
import { reactRouterAdapter } from "@better-judge/ui/react-router";
import { LoginView, type LoginViewProps } from "@better-judge/ui/screens";

import { createMockCredentialStore, createMockLogger } from "./support/mock-credentials.ts";
import {
  createMockProvider,
  createMockSession,
  TEST_CONTEST_REF,
  TEST_INSTANCE,
  TEST_USER,
} from "./support/mock-provider.ts";

const adapter = reactRouterAdapter("/ejudge");

const LocationLine = (): JSX.Element => {
  const location = adapter.useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
};

/** The login form inside a host that can drop it the way leaving the screen does. */
const LoginHost = ({
  takeFilled,
}: {
  readonly takeFilled: LoginViewProps["takeFilled"];
}): JSX.Element => {
  const [isShown, setIsShown] = useState(true);
  return (
    <>
      {isShown && <LoginView {...(takeFilled !== undefined && { takeFilled })} />}
      <button
        onClick={() => {
          setIsShown(false);
        }}
        type="button"
      >
        Покинуть вход
      </button>
      <button
        onClick={() => {
          setIsShown(true);
        }}
        type="button"
      >
        Открыть вход
      </button>
    </>
  );
};

type MountOptions = {
  readonly canLeave?: boolean;
  readonly credentials?: CredentialStore;
  readonly logger?: Logger;
  readonly takeFilled?: LoginViewProps["takeFilled"];
};

const mountLogin = (provider: ContestProvider, entry: string, options: MountOptions = {}) => {
  const { canLeave, takeFilled, ...config } = options;
  const app = createContestApp({ provider, instance: TEST_INSTANCE, ...config });
  const view = render(
    <ContestAppProvider app={app} router={adapter}>
      <MemoryRouter initialEntries={[entry]}>
        <LocationLine />
        {canLeave === true ? <LoginHost takeFilled={takeFilled} /> : <LoginView />}
      </MemoryRouter>
    </ContestAppProvider>,
    { reactStrictMode: true },
  );
  return { ...view, app };
};

/** Writes the way a password manager does: the DOM value changes without React's change tracking noticing. */
const autofill = (input: HTMLInputElement, value: string): void => {
  Reflect.set(HTMLInputElement.prototype, "value", value, input);
};

const hasPasswordInMutationCache = (app: ReturnType<typeof createContestApp>): boolean =>
  app.queryClient
    .getMutationCache()
    .getAll()
    .some((mutation) => JSON.stringify(mutation.state.variables ?? null).includes("s3cret"));

const sessionWithFirstProblem = async (): Promise<ContestSession> => {
  const session = createMockSession();
  const status = await session.status();
  return {
    ...session,
    status: () =>
      Promise.resolve({ ...status, problems: [{ id: problemId("7"), shortName: "G" }] }),
  };
};

const passwordInput = (): HTMLInputElement =>
  screen.getByLabelText<HTMLInputElement>("Пароль", { selector: "input" });

const enterCredentials = async (
  user: ReturnType<typeof userEvent.setup>,
  password = "s3cret",
): Promise<void> => {
  await user.type(screen.getByLabelText("Логин"), "hse26111");
  await user.type(passwordInput(), password);
};

describe("login screen", () => {
  afterEach(() => {
    onlineManager.setOnline(true);
  });

  it.each([
    {
      kind: "forbidden",
      detail: {
        httpStatus: 403,
        requestDiagnostic: {
          operation: "login-json",
          resource: "https://judge.example/cgi-bin/new-register",
          status: 403,
        },
      },
      text: "Доступ запрещён: HTTP 403 on https://judge.example/cgi-bin/new-register by login-json",
    },
    {
      kind: "offline",
      detail: { reason: "curl_60" },
      text: "Нет связи с сервером: curl_60",
    },
  ] as const)("copies the safe login diagnostic after $kind", async ({ kind, detail, text }) => {
    const user = userEvent.setup();
    const login = vi
      .fn<ContestProvider["login"]>()
      .mockRejectedValue(providerError({ kind, retryable: false }, "fixture-private-body", detail));
    mountLogin(createMockProvider({ login }), "/ejudge/login?contestId=2401");
    await enterCredentials(user);
    await user.click(screen.getByRole("button", { name: "Войти" }));
    const diagnostic = await screen.findByRole("alert");
    expect(diagnostic.textContent).toBe(text);
    expect(screen.getByRole("alert")).not.toHaveTextContent(
      /fixture-private-body|s3cret|hse26111/u,
    );
    await user.click(screen.getByRole("button", { name: "Скопировать ошибку" }));
    expect(await navigator.clipboard.readText()).toBe(text);
  });

  it("puts a login from the host into the form once and waits for the user", async () => {
    const user = userEvent.setup();
    const login = vi.fn<ContestProvider["login"]>().mockResolvedValue(createMockSession());
    const logger = createMockLogger();
    const takeFilled = vi
      .fn<() => undefined | { login: string; password: string }>()
      .mockReturnValueOnce({ login: "hse26111", password: "s3cret" });
    const { app } = mountLogin(createMockProvider({ login }), "/ejudge/login?contestId=2401", {
      canLeave: true,
      logger,
      takeFilled,
    });
    const filled = passwordInput();
    expect(
      [screen.getByLabelText("Логин"), filled].map((field) => "value" in field && field.value),
    ).toEqual(["hse26111", "s3cret"]);
    expect(screen.getByRole("button", { name: "Войти" })).toBeEnabled();
    expect(login).not.toHaveBeenCalled();
    // The password is only a property of the field: neither the markup nor the cache has it.
    expect(document.documentElement.outerHTML).not.toContain("s3cret");
    await user.click(screen.getByRole("button", { name: "Покинуть вход" }));
    expect(filled.value).toBe("");
    await user.click(screen.getByRole("button", { name: "Открыть вход" }));
    expect(passwordInput().value).toBe("");
    expect(hasPasswordInMutationCache(app)).toBe(false);
    expect(logger.text()).not.toContain("s3cret");
  });

  it("discards the handover when the initial login is already set", () => {
    const takeFilled = vi
      .fn<NonNullable<LoginViewProps["takeFilled"]>>()
      .mockReturnValueOnce({ login: "student", password: "s3cret" });
    const app = createContestApp({ provider: createMockProvider(), instance: TEST_INSTANCE });
    const view = (initialLogin: string) => (
      <ContestAppProvider app={app} router={adapter}>
        <MemoryRouter initialEntries={["/ejudge/login?contestId=2401"]}>
          <LoginView initialLogin={initialLogin} key={initialLogin} takeFilled={takeFilled} />
        </MemoryRouter>
      </ContestAppProvider>
    );
    const { rerender } = render(view("already"), { reactStrictMode: true });
    expect(screen.getByLabelText("Логин")).toHaveValue("already");
    expect(passwordInput()).toHaveValue("");
    rerender(view(""));
    expect(passwordInput()).toHaveValue("");
    expect(screen.getByLabelText("Логин")).toHaveValue("");
    app.dispose();
  });

  it("opens the contest catalog if sign-in was opened without a contest link", async () => {
    const { app } = mountLogin(createMockProvider(), "/ejudge/login");
    await waitFor(() => {
      expect(screen.getByTestId("location")).toHaveTextContent(/^\/ejudge$/u);
    });
    expect(screen.queryByRole("button", { name: "Войти" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Контест")).not.toBeInTheDocument();
    app.dispose();
  });

  it("signs in with the entered credentials and opens the first problem", async () => {
    const user = userEvent.setup();
    const session = await sessionWithFirstProblem();
    const login = vi.fn<ContestProvider["login"]>((ref) => Promise.resolve({ ...session, ref }));
    const { app } = mountLogin(createMockProvider({ login }), "/ejudge/login?contestId=2401");

    const submit = screen.getByRole("button", { name: "Войти" });
    expect(submit).toBeDisabled();
    await user.type(screen.getByLabelText("Логин"), "hse26111");
    expect(submit).toBeDisabled();
    await user.type(passwordInput(), "s3cret");
    expect(submit).toBeEnabled();

    const password = passwordInput();
    await user.click(submit);

    await waitFor(() => {
      expect(screen.getByTestId("location")).toHaveTextContent("/ejudge/contests/2401/problem/7");
    });
    expect(login).toHaveBeenCalledTimes(1);
    expect(login.mock.calls[0]?.[0]).toEqual(TEST_CONTEST_REF);
    expect(app.getSessionUser(TEST_CONTEST_REF)?.login).toBe("student1");
    expect(password).toHaveValue("");
    expect(hasPasswordInMutationCache(app)).toBe(false);
    app.dispose();
  });

  it("returns to the page named in `next` after signing in", async () => {
    const user = userEvent.setup();
    const { app } = mountLogin(
      createMockProvider(),
      "/ejudge/login?next=%2Fejudge%2Fcontests%2F2401%2Fruns",
    );

    await user.type(screen.getByLabelText("Логин"), "hse26111");
    await user.type(passwordInput(), "s3cret");
    await user.click(screen.getByRole("button", { name: "Войти" }));

    await waitFor(() => {
      expect(screen.getByTestId("location")).toHaveTextContent("/ejudge/contests/2401/runs");
    });
    expect(hasPasswordInMutationCache(app)).toBe(false);
    app.dispose();
  });

  it("submits credentials filled by a password manager without further typing", async () => {
    const user = userEvent.setup();
    const login = vi.fn<ContestProvider["login"]>((ref) =>
      Promise.resolve({ ...createMockSession(), ref }),
    );
    const { app } = mountLogin(createMockProvider({ login }), "/ejudge/login?contestId=2401");
    const submit = screen.getByRole("button", { name: "Войти" });
    expect(submit).toBeDisabled();

    autofill(screen.getByLabelText<HTMLInputElement>("Логин"), "hse26111");
    autofill(passwordInput(), "s3cret");

    for (const type of ["animationstart", "webkitAnimationStart"]) {
      const event = new Event(type, { bubbles: true });
      Object.defineProperty(event, "animationName", { value: "bj-autofill-start" });
      fireEvent(passwordInput(), event);
    }
    expect(submit).toBeEnabled();
    await user.click(submit);

    await waitFor(() => {
      expect(screen.getByTestId("location")).toHaveTextContent(/^\/ejudge\/contests\/2401\//u);
    });
    expect(login).toHaveBeenCalledTimes(1);
    expect(login.mock.calls[0]?.[1]).toEqual({ login: "hse26111", password: "s3cret" });
    expect(hasPasswordInMutationCache(app)).toBe(false);
    app.dispose();
  });

  it("accepts native autofill without events when the credential request fails", async () => {
    const credentials = createMockCredentialStore();
    credentials.get.mockRejectedValue(new Error("private diagnostic"));
    const logger = createMockLogger();
    const login = vi.fn<ContestProvider["login"]>((ref) =>
      Promise.resolve({ ...createMockSession(), ref }),
    );
    const { app } = mountLogin(createMockProvider({ login }), "/ejudge/login?contestId=2401", {
      credentials,
      logger,
    });
    const submit = screen.getByRole("button", { name: "Войти" });
    autofill(screen.getByLabelText<HTMLInputElement>("Логин"), "student1");
    autofill(passwordInput(), "s3cret");
    await waitFor(() => {
      expect(submit).toBeEnabled();
    });
    await userEvent.setup().click(submit);
    await waitFor(() => {
      expect(login).toHaveBeenCalledOnce();
    });
    expect(logger.warn).toHaveBeenCalledExactlyOnceWith("Credential lookup failed");
    expect(logger.text()).not.toContain("private diagnostic");
    app.dispose();
  });

  it("keeps the filled login when the user edits the password", async () => {
    const user = userEvent.setup();
    const { app } = mountLogin(createMockProvider(), "/ejudge/login?contestId=2401");
    const loginInput = screen.getByLabelText<HTMLInputElement>("Логин");
    autofill(loginInput, "hse26111");
    autofill(passwordInput(), "s3cret");
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Войти" })).toBeEnabled();
    });

    await user.type(passwordInput(), "!");

    expect(loginInput).toHaveValue("hse26111");
    expect(passwordInput()).toHaveValue("s3cret!");
    expect(screen.getByRole("button", { name: "Войти" })).toBeEnabled();
    app.dispose();
  });

  it("keeps a refused password in the field until leaving without retaining it in the mutation cache", async () => {
    const user = userEvent.setup();
    const login = vi.fn<ContestProvider["login"]>(() =>
      Promise.reject(providerError({ kind: "invalidCredentials", retryable: false }, null)),
    );
    const { app, unmount } = mountLogin(
      createMockProvider({ login }),
      "/ejudge/login?contestId=2401",
    );

    await user.type(screen.getByLabelText("Логин"), "hse26111");
    await user.type(passwordInput(), "s3cret");
    await user.click(screen.getByRole("button", { name: "Войти" }));

    expect(await screen.findByText("Неверный логин или пароль")).toBeVisible();
    expect(screen.getByLabelText("Логин")).toHaveValue("hse26111");
    const password = passwordInput();
    expect(password).toHaveValue("s3cret");
    expect(screen.getByRole("button", { name: "Войти" })).toBeEnabled();
    expect(login).toHaveBeenCalledTimes(1);
    expect(hasPasswordInMutationCache(app)).toBe(false);

    unmount();
    expect(password).toHaveValue("");
    app.dispose();
  });

  it("never signs in with the password of a form that was left while offline", async () => {
    const user = userEvent.setup();
    const login = vi.fn<ContestProvider["login"]>((ref) =>
      Promise.resolve({ ...createMockSession(), ref }),
    );
    const { app } = mountLogin(createMockProvider({ login }), "/ejudge/login?contestId=2401", {
      canLeave: true,
    });
    onlineManager.setOnline(false);
    await enterCredentials(user);
    await user.click(screen.getByRole("button", { name: "Войти" }));

    const password = passwordInput();
    expect(login).not.toHaveBeenCalled();
    expect(password).toHaveValue("s3cret");

    // The user leaves the form; the connection returns afterwards.
    await user.click(screen.getByRole("button", { name: "Покинуть вход" }));
    expect(screen.queryByLabelText("Логин")).toBeNull();
    expect(password).toHaveValue("");
    await act(async () => {
      onlineManager.setOnline(true);
      await app.queryClient.resumePausedMutations();
    });

    expect(login).not.toHaveBeenCalled();
    expect(hasPasswordInMutationCache(app)).toBe(false);
    // The deferred request is closed, not left waiting for another chance.
    expect(
      app.queryClient
        .getMutationCache()
        .getAll()
        .map((mutation) => mutation.state.status),
    ).toEqual(["error"]);
    expect(screen.getByTestId("location")).toHaveTextContent("/ejudge/login?contestId=2401");
    app.dispose();
  });

  it("signs in once the connection is back while the form is still open", async () => {
    const user = userEvent.setup();
    const session = await sessionWithFirstProblem();
    const login = vi.fn<ContestProvider["login"]>((ref) => Promise.resolve({ ...session, ref }));
    const { app } = mountLogin(createMockProvider({ login }), "/ejudge/login?contestId=2401");
    onlineManager.setOnline(false);
    await enterCredentials(user);
    await user.click(screen.getByRole("button", { name: "Войти" }));
    expect(login).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Входим" })).toBeDisabled();

    // The connection returns while the form is still open: the waiting request is sent once.
    await act(async () => {
      onlineManager.setOnline(true);
      await app.queryClient.resumePausedMutations();
    });
    await waitFor(() => {
      expect(screen.getByTestId("location")).toHaveTextContent("/ejudge/contests/2401/problem/7");
    });
    expect(login).toHaveBeenCalledTimes(1);
    expect(login.mock.calls[0]?.[1]).toEqual({ login: "hse26111", password: "s3cret" });
    expect(hasPasswordInMutationCache(app)).toBe(false);
    app.dispose();
  });

  it("sends only the password entered for the current attempt", async () => {
    const user = userEvent.setup();
    const login = vi.fn<ContestProvider["login"]>(() =>
      Promise.reject(providerError({ kind: "invalidCredentials", retryable: false }, null)),
    );
    const { app } = mountLogin(createMockProvider({ login }), "/ejudge/login?contestId=2401");
    await enterCredentials(user, "first");
    await user.click(screen.getByRole("button", { name: "Войти" }));
    expect(await screen.findByText("Неверный логин или пароль")).toBeVisible();

    // Replacing a refused password prepares a separate sign-in attempt.
    fireEvent.input(passwordInput(), { target: { value: "second" } });
    await user.click(screen.getByRole("button", { name: "Войти" }));
    await waitFor(() => {
      expect(login).toHaveBeenCalledTimes(2);
    });
    expect(login.mock.calls.map((call) => call[1].password)).toEqual(["first", "second"]);
    expect(hasPasswordInMutationCache(app)).toBe(false);
    app.dispose();
  });

  it("offers the typed password to the password manager after a successful sign-in", async () => {
    const user = userEvent.setup();
    const credentials = createMockCredentialStore();
    // The judge confirms the canonical login, which differs in case from what was typed.
    const login = vi.fn<ContestProvider["login"]>((ref) =>
      Promise.resolve({ ...createMockSession(), ref }),
    );
    const { app } = mountLogin(createMockProvider({ login }), "/ejudge/login?contestId=2401", {
      credentials,
    });

    await user.type(screen.getByLabelText("Логин"), "Student1");
    await user.type(passwordInput(), "s3cret");
    await user.click(screen.getByRole("button", { name: "Войти" }));

    await waitFor(() => {
      expect(credentials.store).toHaveBeenCalledExactlyOnceWith({
        login: "student1",
        password: "s3cret",
      });
    });
    expect(app.getSessionUser(TEST_CONTEST_REF)?.login).toBe("student1");
    expect(credentials.get).toHaveBeenCalledWith(expect.any(AbortSignal));
    expect(credentials.preventSilentAccess).not.toHaveBeenCalled();
    app.dispose();
  });

  it("does not offer the password after a refused sign-in", async () => {
    const user = userEvent.setup();
    const credentials = createMockCredentialStore();
    const login = vi.fn<ContestProvider["login"]>(() =>
      Promise.reject(providerError({ kind: "invalidCredentials", retryable: false }, null)),
    );
    const { app } = mountLogin(createMockProvider({ login }), "/ejudge/login?contestId=2401", {
      credentials,
    });

    await user.type(screen.getByLabelText("Логин"), "student1");
    await user.type(passwordInput(), "s3cret");
    await user.click(screen.getByRole("button", { name: "Войти" }));

    expect(await screen.findByText("Неверный логин или пароль")).toBeVisible();
    expect(credentials.store).not.toHaveBeenCalled();
    expect(app.getSessionUser(TEST_CONTEST_REF)).toBeUndefined();
    expect(hasPasswordInMutationCache(app)).toBe(false);
    app.dispose();
  });

  it("stays signed in and logs the refusal without the password when the password manager refuses", async () => {
    const user = userEvent.setup();
    const credentials = createMockCredentialStore();
    credentials.store.mockRejectedValue(new Error("manager refused s3cret"));
    const logger = createMockLogger();
    const { app } = mountLogin(createMockProvider(), "/ejudge/login?contestId=2401", {
      credentials,
      logger,
    });

    await user.type(screen.getByLabelText("Логин"), "student1");
    await user.type(passwordInput(), "s3cret");
    await user.click(screen.getByRole("button", { name: "Войти" }));

    await waitFor(() => {
      expect(screen.getByTestId("location")).toHaveTextContent(/^\/ejudge\/contests\/2401\//u);
    });
    expect(app.getSessionUser(TEST_CONTEST_REF)?.login).toBe("student1");
    expect(logger.text()).toContain("Credential store failed");
    expect(logger.text()).not.toContain("s3cret");
    app.dispose();
  });

  it("offers the password of a sign-in that waited for the connection once it really went through", async () => {
    const user = userEvent.setup();
    const credentials = createMockCredentialStore();
    const session = await sessionWithFirstProblem();
    const login = vi.fn<ContestProvider["login"]>((ref) => Promise.resolve({ ...session, ref }));
    const { app } = mountLogin(createMockProvider({ login }), "/ejudge/login?contestId=2401", {
      credentials,
    });
    onlineManager.setOnline(false);
    await enterCredentials(user);
    await user.click(screen.getByRole("button", { name: "Войти" }));

    // Nothing has been sent yet, so nothing is offered.
    expect(credentials.store).not.toHaveBeenCalled();
    await act(async () => {
      onlineManager.setOnline(true);
      await app.queryClient.resumePausedMutations();
    });
    await waitFor(() => {
      expect(credentials.store).toHaveBeenCalledExactlyOnceWith({
        login: "student1",
        password: "s3cret",
      });
    });
    expect(login).toHaveBeenCalledTimes(1);
    app.dispose();
  });

  it("does not offer the password of a form that was left while offline", async () => {
    const user = userEvent.setup();
    const credentials = createMockCredentialStore();
    const login = vi.fn<ContestProvider["login"]>((ref) =>
      Promise.resolve({ ...createMockSession(), ref }),
    );
    const { app } = mountLogin(createMockProvider({ login }), "/ejudge/login?contestId=2401", {
      canLeave: true,
      credentials,
    });
    onlineManager.setOnline(false);
    await enterCredentials(user);
    await user.click(screen.getByRole("button", { name: "Войти" }));
    await user.click(screen.getByRole("button", { name: "Покинуть вход" }));
    await act(async () => {
      onlineManager.setOnline(true);
      await app.queryClient.resumePausedMutations();
    });

    expect(login).not.toHaveBeenCalled();
    expect(credentials.store).not.toHaveBeenCalled();
    app.dispose();
  });
});

const accountProvider = () => {
  const session = createMockSession();
  const direct = vi.fn<ContestProvider["login"]>();
  const login = vi.fn<NonNullable<ContestProvider["account"]>["login"]>(() =>
    Promise.resolve({
      user: session.user,
      catalog: { load: () => Promise.resolve([]) },
      enter: () => Promise.resolve(session),
      logout: () => Promise.resolve(),
    }),
  );
  return {
    direct,
    login,
    provider: { ...createMockProvider({ login: direct }), account: { login } },
  };
};

describe("account password manager", () => {
  it("uses saved credentials once for the account without selecting a contest", async () => {
    const saved = { login: "student1", password: "s3cret" };
    const credentials = createMockCredentialStore();
    credentials.get.mockResolvedValueOnce(saved);
    const { direct, login, provider } = accountProvider();
    const { app } = mountLogin(provider, "/ejudge/login", { credentials });
    await waitFor(() => {
      expect(login).toHaveBeenCalledTimes(1);
    });
    expect(credentials.get).toHaveBeenCalledOnce();
    expect(login).toHaveBeenCalledWith(TEST_INSTANCE, saved, expect.any(AbortSignal));
    expect(direct).not.toHaveBeenCalled();
    expect(credentials.store).not.toHaveBeenCalled();
    expect(hasPasswordInMutationCache(app)).toBe(false);
    app.dispose();
  });

  it.each(["saved", "manual"])(
    "masks a %s account password while the judge responds",
    async (source) => {
      const saved = { login: "student1", password: "s3cret" };
      const credentials = createMockCredentialStore(source === "saved" ? saved : undefined);
      const { login, provider } = accountProvider();
      const response = Promise.withResolvers<never>();
      login.mockReturnValueOnce(response.promise);
      const { app, unmount } = mountLogin(provider, "/ejudge/login", { credentials });

      if (source === "manual") {
        const user = userEvent.setup();
        await enterCredentials(user);
        await user.click(screen.getByRole("button", { name: "Войти" }));
      }
      await screen.findByRole("button", { name: /^Входим/u });
      const input = passwordInput();
      expect(input).toHaveAttribute("placeholder", "••••••");
      expect(input).toHaveValue(source === "saved" ? "" : "s3cret");
      expect(hasPasswordInMutationCache(app)).toBe(false);

      response.reject(providerError({ kind: "invalidCredentials", retryable: false }, "denied"));
      await screen.findByRole("alert");
      expect(input).not.toHaveAttribute("placeholder");
      expect(input).toHaveValue(source === "saved" ? "" : "s3cret");
      expect(credentials.store).not.toHaveBeenCalled();
      unmount();
      expect(input).toHaveValue("");
      app.dispose();
    },
  );

  it.each([1, 2, 3])("accepts a browser-confirmed autofill on sign-in %i", async () => {
    const saved = { login: "student1", password: "s3cret" };
    const credentials = createMockCredentialStore();
    const selection = Promise.withResolvers<typeof saved>();
    credentials.get.mockReturnValueOnce(selection.promise);
    const { login, provider } = accountProvider();
    const { app, unmount } = mountLogin(provider, "/ejudge/login", { credentials });

    await waitFor(() => {
      expect(credentials.get).toHaveBeenCalledOnce();
    });
    autofill(screen.getByLabelText<HTMLInputElement>("Логин"), saved.login);
    autofill(passwordInput(), saved.password);
    selection.resolve(saved);

    await waitFor(() => {
      expect(login).toHaveBeenCalledExactlyOnceWith(TEST_INSTANCE, saved, expect.any(AbortSignal));
    });
    expect(credentials.store).not.toHaveBeenCalled();
    unmount();
    app.dispose();
  });

  it("leaves different credentials typed during browser selection in the form", async () => {
    const credentials = createMockCredentialStore();
    const selection = Promise.withResolvers<{ login: string; password: string }>();
    credentials.get.mockReturnValueOnce(selection.promise);
    const { login, provider } = accountProvider();
    const { app } = mountLogin(provider, "/ejudge/login", { credentials });

    await waitFor(() => {
      expect(credentials.get).toHaveBeenCalledOnce();
    });
    await enterCredentials(userEvent.setup(), "different");
    await act(async () => {
      selection.resolve({ login: "student1", password: "s3cret" });
      await selection.promise;
    });

    expect(login).not.toHaveBeenCalled();
    expect(passwordInput()).toHaveValue("different");
    app.dispose();
  });

  it("offers a manually entered password only after account acceptance", async () => {
    const user = userEvent.setup();
    const credentials = createMockCredentialStore();
    const { provider } = accountProvider();
    const { app } = mountLogin(provider, "/ejudge/login", { credentials });
    await enterCredentials(user);
    await user.click(screen.getByRole("button", { name: "Войти" }));
    await waitFor(() => {
      expect(credentials.store).toHaveBeenCalledExactlyOnceWith({
        login: "student1",
        password: "s3cret",
      });
    });
    app.dispose();
  });

  it("never resubmits a refused saved password via the contest endpoint", async () => {
    const credentials = createMockCredentialStore({ login: "student1", password: "s3cret" });
    const { direct, login, provider } = accountProvider();
    login.mockRejectedValue(
      providerError({ kind: "invalidCredentials", retryable: false }, "denied"),
    );
    const { app } = mountLogin(provider, "/ejudge/login?contestId=2401", { credentials });
    await screen.findByRole("alert");
    expect(login).toHaveBeenCalledTimes(1);
    expect(passwordInput().value).toBe("");
    expect(credentials.store).not.toHaveBeenCalled();
    expect(direct).not.toHaveBeenCalled();
    app.dispose();
  });
});

/** The address sign-in returns to: contest 2401 with the account already signed in. */
const ACCOUNT_DESTINATION = "/ejudge/login?next=/ejudge/contests/2401";

/** A signed-in account at the address a sign-in returns to. */
const mountAccountAt = async (provider: ContestProvider) => {
  const app = createContestApp({ provider, instance: TEST_INSTANCE });
  await app.account?.login({ login: TEST_USER.login, password: "example" });
  const view = render(
    <ContestAppProvider app={app} router={adapter}>
      <MemoryRouter initialEntries={[ACCOUNT_DESTINATION]}>
        <LoginView />
      </MemoryRouter>
    </ContestAppProvider>,
    { reactStrictMode: true },
  );
  return { ...view, app };
};

describe("sign-in refused for too many requests", () => {
  it("counts the server's wait down in the sign-in button and keeps it out of the line", async () => {
    // Only the clock and the counter are frozen; the form and the test keep their own timers.
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    try {
      const user = userEvent.setup();
      const login = vi.fn<ContestProvider["login"]>(() =>
        Promise.reject(
          Object.assign(
            providerError({ kind: "rateLimited", retryable: false }, null, {
              requestDiagnostic: {
                operation: "login-json",
                resource: "https://judge.example/cgi-bin/new-register",
                status: 429,
              },
            }),
            { retryAfterMs: 3000, retryAt: Date.now() + 3000 },
          ),
        ),
      );
      const { app } = mountLogin(createMockProvider({ login }), "/ejudge/login?contestId=2401");
      await enterCredentials(user);
      await user.click(screen.getByRole("button", { name: "Войти" }));
      const waiting = await screen.findByRole("button", { name: "Войти через 3 с" });
      expect(waiting).toBeDisabled();
      const line =
        "Слишком много запросов: HTTP 429 on https://judge.example/cgi-bin/new-register by login-json";
      expect(screen.getByRole("alert")).toHaveTextContent(line);
      expect(screen.getByRole("alert")).not.toHaveTextContent("повторить через");

      act(() => {
        vi.advanceTimersByTime(2100);
      });
      expect(screen.getByRole("button", { name: "Войти через 1 с" })).toBeDisabled();
      act(() => {
        vi.advanceTimersByTime(1100);
      });
      const ready = screen.getByRole("button", { name: "Войти" });
      expect(ready).toBeEnabled();
      await user.click(ready);
      expect(login).toHaveBeenCalledTimes(2);
      app.dispose();
    } finally {
      vi.useRealTimers();
    }
  });
});

/** The judge's refusal to enter contest 2401, at the given HTTP status. */
const enterRequest = (status: number) => ({
  requestDiagnostic: {
    operation: "enter-contest-json",
    resource: "https://judge.example.test/cgi-bin/new-register",
    status,
  },
});

const ENTER_REFUSAL_LINE = (status: number): string =>
  `HTTP ${String(status)} on https://judge.example.test/cgi-bin/new-register by enter-contest-json`;

/** An account whose every attempt to enter a contest the judge refuses. */
const accountRefusingEnter = (enter: AccountSession["enter"]): ContestProvider => {
  const session = createMockSession();
  return {
    ...createMockProvider(),
    account: {
      login: () =>
        Promise.resolve({
          user: session.user,
          catalog: { load: () => Promise.resolve([]) },
          enter,
          logout: () => Promise.resolve(),
        }),
    },
  };
};

describe("contest that could not be opened", () => {
  it("shows the way out as a secondary button to the left of the main retry", async () => {
    const user = userEvent.setup();
    const enter = vi.fn<AccountSession["enter"]>(() =>
      Promise.reject(
        providerError(
          { kind: "forbidden", retryable: false },
          "fixture raw reply",
          enterRequest(403),
        ),
      ),
    );
    const { app } = await mountAccountAt(accountRefusingEnter(enter));
    expect(
      await screen.findByRole("heading", { name: "Не удалось открыть контест №2401" }),
    ).toBeVisible();
    expect(screen.getByText(ENTER_REFUSAL_LINE(403))).toBeVisible();
    expect(screen.queryByText("fixture raw reply")).not.toBeInTheDocument();

    const out = screen.getByRole("link", { name: "Все контесты" });
    const retry = screen.getByRole("button", { name: "Повторить" });
    expect(out).toHaveAttribute("href", "/ejudge");
    // Styled as a secondary button of the same height as the main one, not as a text link.
    expect(out).toHaveClass("h-10", "border", "border-rule", "bg-card", "no-underline");
    expect(retry).toHaveClass("h-10", "border-0", "bg-ink");
    expect(out.compareDocumentPosition(retry) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);

    await user.click(retry);
    expect(enter).toHaveBeenCalledTimes(2);
    app.dispose();
  });

  it("counts the server's wait down in the retry button", async () => {
    const retryAt = Date.now() + 60_000;
    const refusal = Object.assign(
      providerError({ kind: "rateLimited", retryable: false }, null, enterRequest(429)),
      { retryAfterMs: 60_000, retryAt },
    );
    const enter = vi.fn<AccountSession["enter"]>(() =>
      Promise.reject(providerFailureForUi(refusal)),
    );
    const { app } = await mountAccountAt(accountRefusingEnter(enter));
    const retry = await screen.findByRole("button", { name: /^Повторить через \d+ с$/u });
    expect(retry).toBeDisabled();
    expect(screen.getByText(ENTER_REFUSAL_LINE(429))).toBeVisible();
    app.dispose();
  });
});
