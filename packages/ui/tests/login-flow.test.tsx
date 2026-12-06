import type { JSX } from "react";

import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";

import {
  type ContestProvider,
  type ContestSession,
  problemId,
  providerError,
} from "@better-judge/contract";
import { ContestAppProvider, createContestApp } from "@better-judge/ui";
import { reactRouterAdapter } from "@better-judge/ui/react-router";
import { LoginView } from "@better-judge/ui/screens";

import {
  createMockProvider,
  createMockSession,
  TEST_CONTEST_REF,
  TEST_INSTANCE,
} from "./support/mock-provider.ts";

const adapter = reactRouterAdapter("/ejudge");

const LocationLine = (): JSX.Element => {
  const location = adapter.useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
};

const mountLogin = (provider: ContestProvider, entry: string) => {
  const app = createContestApp({ provider, instance: TEST_INSTANCE });
  const view = render(
    <ContestAppProvider app={app} router={adapter}>
      <MemoryRouter initialEntries={[entry]}>
        <LocationLine />
        <LoginView />
      </MemoryRouter>
    </ContestAppProvider>,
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

describe("login screen", () => {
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

    await user.click(submit);

    await waitFor(() => {
      expect(screen.getByTestId("location")).toHaveTextContent("/ejudge/2401/7");
    });
    expect(login).toHaveBeenCalledTimes(1);
    expect(login.mock.calls[0]?.[0]).toEqual(TEST_CONTEST_REF);
    expect(app.getSessionUser(TEST_CONTEST_REF)?.login).toBe("student1");
    expect(passwordInput()).toHaveValue("");
    expect(hasPasswordInMutationCache(app)).toBe(false);
    app.dispose();
  });

  it("returns to the page named in `next` after signing in", async () => {
    const user = userEvent.setup();
    const { app } = mountLogin(
      createMockProvider(),
      "/ejudge/login?contestId=2401&next=%2Fejudge%2F2401%2Fruns",
    );

    await user.type(screen.getByLabelText("Логин"), "hse26111");
    await user.type(passwordInput(), "s3cret");
    await user.click(screen.getByRole("button", { name: "Войти" }));

    await waitFor(() => {
      expect(screen.getByTestId("location")).toHaveTextContent("/ejudge/2401/runs");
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

    await waitFor(() => {
      expect(submit).toBeEnabled();
    });
    await user.click(submit);

    await waitFor(() => {
      expect(screen.getByTestId("location")).toHaveTextContent(/^\/ejudge\/2401\//u);
    });
    expect(login).toHaveBeenCalledTimes(1);
    expect(login.mock.calls[0]?.[1]).toEqual({ login: "hse26111", password: "s3cret" });
    expect(hasPasswordInMutationCache(app)).toBe(false);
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

  it("keeps the login after a refused sign-in, clears the password, and retains no password", async () => {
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

    expect(await screen.findByText("Не удалось войти")).toBeVisible();
    expect(screen.getByLabelText("Логин")).toHaveValue("hse26111");
    expect(passwordInput()).toHaveValue("");
    expect(screen.getByRole("button", { name: "Войти" })).toBeDisabled();
    expect(login).toHaveBeenCalledTimes(1);

    unmount();
    expect(hasPasswordInMutationCache(app)).toBe(false);
    app.dispose();
  });
});
