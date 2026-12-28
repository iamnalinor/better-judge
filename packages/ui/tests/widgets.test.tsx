import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  type ContestSession,
  type CredentialStore,
  type DeadlineNote,
  problemId,
  providerError,
} from "@better-judge/contract";
import { ContestAppProvider, createContestApp } from "@better-judge/ui";
import { reactRouterAdapter } from "@better-judge/ui/react-router";
import {
  AccountMenu,
  BackToContestsLink,
  ConnectionBanner,
  ContestNavTabs,
  DeadlineBadge,
} from "@better-judge/ui/widgets";

import {
  createMockProvider,
  createMockSession,
  TEST_CONTEST_REF,
  TEST_INSTANCE,
} from "./support/mock-provider.ts";

const adapter = reactRouterAdapter("/ejudge");

const createCredentialsStub = (): CredentialStore => ({
  get: vi.fn<CredentialStore["get"]>(() => Promise.resolve(null)),
  store: vi.fn<CredentialStore["store"]>(() => Promise.resolve()),
  preventSilentAccess: vi.fn<CredentialStore["preventSilentAccess"]>(() => Promise.resolve()),
});

afterEach(() => {
  vi.useRealTimers();
});

describe("header widgets", () => {
  it("hides contest-scoped widgets when there is no session or no contest", () => {
    const app = createContestApp({ provider: createMockProvider(), instance: TEST_INSTANCE });
    render(
      <ContestAppProvider app={app} router={adapter}>
        <MemoryRouter initialEntries={["/ejudge"]}>
          <ContestNavTabs />
          <AccountMenu />
          <DeadlineBadge />
        </MemoryRouter>
      </ContestAppProvider>,
    );

    expect(screen.queryByRole("navigation", { name: "Разделы контеста" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Выйти/u })).toBeNull();
    app.dispose();
  });

  it("renders ContestNavTabs outside screens and shows Результаты only with standings feature", async () => {
    const app = createContestApp({ provider: createMockProvider(), instance: TEST_INSTANCE });
    const base = createMockSession();
    app.setSession(base);

    const view = render(
      <ContestAppProvider app={app} router={adapter}>
        <MemoryRouter initialEntries={["/ejudge/contests/2401/problem/1"]}>
          <ContestNavTabs />
        </MemoryRouter>
      </ContestAppProvider>,
    );

    expect(await screen.findByRole("link", { name: "Задачи" })).toHaveAttribute(
      "href",
      "/ejudge/contests/2401",
    );
    expect(screen.getByRole("link", { name: "Посылки" })).toHaveAttribute(
      "href",
      "/ejudge/contests/2401/runs",
    );
    expect(screen.queryByRole("link", { name: "Результаты" })).toBeNull();

    act(() => {
      app.setSession({
        ...base,
        standings: {
          load: () =>
            Promise.resolve({
              problems: [],
              rows: [],
              frozen: false,
              virtual: false,
            }),
        },
      });
    });

    expect(await screen.findByRole("link", { name: "Результаты" })).toHaveAttribute(
      "href",
      "/ejudge/contests/2401/standings",
    );
    view.unmount();
    app.dispose();
  });

  it("renders BackToContestsLink only when catalog is available", async () => {
    const withoutCatalog = createContestApp({
      provider: createMockProvider(),
      instance: TEST_INSTANCE,
    });
    const first = render(
      <ContestAppProvider app={withoutCatalog} router={adapter}>
        <MemoryRouter initialEntries={["/ejudge/contests/2401/problem/1"]}>
          <BackToContestsLink />
        </MemoryRouter>
      </ContestAppProvider>,
    );
    expect(screen.queryByRole("link", { name: "Контесты" })).toBeNull();
    first.unmount();
    withoutCatalog.dispose();

    const withCatalog = createContestApp({
      provider: {
        ...createMockProvider(),
        catalog: () => Promise.resolve({ load: () => Promise.resolve([]) }),
      },
      instance: TEST_INSTANCE,
    });
    render(
      <ContestAppProvider app={withCatalog} router={adapter}>
        <MemoryRouter initialEntries={["/ejudge/contests/2401/problem/1"]}>
          <BackToContestsLink label="Все контесты" />
        </MemoryRouter>
      </ContestAppProvider>,
    );
    expect(await screen.findByRole("link", { name: "Все контесты" })).toHaveAttribute(
      "href",
      "/ejudge",
    );
    withCatalog.dispose();
  });

  it("opens ConnectionBanner on network failure and closes after recovery", async () => {
    let shouldFail = true;
    const base = createMockProvider();
    const app = createContestApp({
      provider: {
        ...base,
        contestInfo: async (ref, sig) => {
          if (shouldFail) {
            throw providerError({ kind: "offline", retryable: true }, new Error("net"));
          }
          return await base.contestInfo(ref, sig);
        },
      },
      instance: TEST_INSTANCE,
      defaultContestId: TEST_CONTEST_REF.contestId,
    });

    render(
      <ContestAppProvider app={app} router={adapter}>
        <MemoryRouter initialEntries={["/ejudge"]}>
          <ConnectionBanner />
        </MemoryRouter>
      </ContestAppProvider>,
    );

    const banner = screen.getByRole("status", { hidden: true });
    expect(banner).toHaveAttribute("data-open", "false");

    act(() => {
      app.connection.reportNetworkError(
        providerError({ kind: "offline", retryable: true }, new Error("net")),
      );
    });
    expect(banner).toHaveAttribute("data-open", "true");
    expect(screen.getByText("Пропала связь. Переподключаемся")).toBeVisible();

    shouldFail = false;
    await userEvent.click(screen.getByRole("button", { name: "Проверить соединение" }));
    await waitFor(() => {
      expect(banner).toHaveAttribute("data-open", "false");
    });
    app.dispose();
  });

  it("logs out through AccountMenu, calls preventSilentAccess, and clears ['bj'] cache", async () => {
    const user = userEvent.setup();
    const credentials = createCredentialsStub();
    const app = createContestApp({
      provider: createMockProvider(),
      instance: TEST_INSTANCE,
      credentials,
    });
    const logoutSpy = vi.fn<ContestSession["logout"]>(() => Promise.resolve());
    const session = { ...createMockSession(), logout: logoutSpy };
    app.setSession(session);
    app.queryClient.setQueryData(
      [
        "bj",
        "contest",
        TEST_INSTANCE.origin,
        TEST_INSTANCE.entryPath,
        "2401",
        session.user.id,
        "status",
      ],
      {
        cached: true,
      },
    );

    render(
      <ContestAppProvider app={app} router={adapter}>
        <MemoryRouter initialEntries={["/ejudge/contests/2401/problem/1"]}>
          <AccountMenu />
        </MemoryRouter>
      </ContestAppProvider>,
    );

    const button = await screen.findByRole("button", { name: /Выйти/u });
    await user.click(button);

    await waitFor(() => {
      expect(logoutSpy).toHaveBeenCalledTimes(1);
    });
    expect(credentials.preventSilentAccess).toHaveBeenCalledTimes(1);
    expect(app.getSession(TEST_CONTEST_REF)).toBeUndefined();
    expect(app.queryClient.getQueryCache().findAll({ queryKey: ["bj", "contest"] })).toHaveLength(
      0,
    );
    app.dispose();
  });

  it("shows DeadlineBadge with ticking countdown under 24h and keeps title uninflected", async () => {
    vi.useFakeTimers();
    const now = new Date("2026-12-07T10:00:00Z").getTime();
    vi.setSystemTime(now);
    const notes: readonly DeadlineNote[] = [
      {
        at: now + 3 * 3600 * 1000 + 5000,
        title: "Мягкий дедлайн",
        note: "−20% за сутки",
        problemId: problemId("1"),
      },
    ];
    const app = createContestApp({ provider: createMockProvider(), instance: TEST_INSTANCE });
    app.setSession({
      ...createMockSession(),
      deadlines: { load: () => Promise.resolve(notes) },
    });

    render(
      <ContestAppProvider app={app} router={adapter}>
        <MemoryRouter initialEntries={["/ejudge/contests/2401/problem/1"]}>
          <DeadlineBadge />
        </MemoryRouter>
      </ContestAppProvider>,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    const badge = screen.getByText(/Мягкий дедлайн: осталось 3:00:05/u);
    expect(badge.closest("span[title]")).toHaveAttribute(
      "title",
      expect.stringContaining("−20% за сутки"),
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(screen.getByText(/Мягкий дедлайн: осталось 3:00:03/u)).toBeVisible();
    app.dispose();
  });

  it("uses the eJudge clock when the local countdown would already have expired", async () => {
    vi.useFakeTimers();
    const now = new Date("2026-12-07T10:00:00Z").getTime();
    vi.setSystemTime(now);
    const app = createContestApp({ provider: createMockProvider(), instance: TEST_INSTANCE });
    const session = createMockSession();
    const status = await session.status();
    app.setSession({
      ...session,
      status: () => Promise.resolve({ ...status, clockOffsetMs: -10 * 60_000 }),
      deadlines: {
        load: () => Promise.resolve([{ at: now - 5 * 60_000, title: "Дедлайн" }]),
      },
    });

    render(
      <ContestAppProvider app={app} router={adapter}>
        <MemoryRouter initialEntries={["/ejudge/contests/2401/problem/1"]}>
          <DeadlineBadge compact />
        </MemoryRouter>
      </ContestAppProvider>,
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(screen.getByText("0:05:00")).toBeVisible();
    app.dispose();
  });

  it("uses the prototype label and full month for an upcoming contest deadline", async () => {
    const at = Date.UTC(2026, 11, 12, 7);
    const zone =
      new Intl.DateTimeFormat().resolvedOptions().timeZone === "Europe/Moscow" ? "" : " МСК";
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 7, 10).getTime());
    const app = createContestApp({ provider: createMockProvider(), instance: TEST_INSTANCE });
    app.setSession({
      ...createMockSession(),
      deadlines: { load: () => Promise.resolve([{ at, title: "Дедлайн" }]) },
    });
    render(
      <ContestAppProvider app={app} router={adapter}>
        <MemoryRouter initialEntries={["/ejudge/contests/2401/problem/1"]}>
          <DeadlineBadge />
          <DeadlineBadge compact />
        </MemoryRouter>
      </ContestAppProvider>,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(screen.getByText(`До 12 декабря, 10:00${zone}`)).toBeVisible();
    expect(screen.getByText(`до 12 дек, 10:00${zone}`)).toBeVisible();
    app.dispose();
  });

  it("shows the latest past DeadlineNote muted when no upcoming notes remain", async () => {
    const now = Date.now();
    const app = createContestApp({ provider: createMockProvider(), instance: TEST_INSTANCE });
    app.setSession({
      ...createMockSession(),
      deadlines: {
        load: () =>
          Promise.resolve([
            { at: now - 7_200_000, title: "Первый срок" },
            {
              at: now - 3_600_000,
              title: "Жёсткий дедлайн",
              note: "после — посылки не принимаются",
            },
          ]),
      },
    });

    render(
      <ContestAppProvider app={app} router={adapter}>
        <MemoryRouter initialEntries={["/ejudge/contests/2401/problem/1"]}>
          <DeadlineBadge />
        </MemoryRouter>
      </ContestAppProvider>,
    );

    const badge = await screen.findByText(/^Жёсткий дедлайн · /u);
    expect(badge.closest("span[title]")).toHaveClass("text-muted");
    fireEvent.mouseOver(badge);
    expect(badge.closest("span[title]")).toHaveAttribute(
      "title",
      expect.stringContaining("после — посылки не принимаются"),
    );
    app.dispose();
  });

  it("renders a site adapter's custom headerLabel directly", async () => {
    const now = Date.now();
    const app = createContestApp({ provider: createMockProvider(), instance: TEST_INSTANCE });
    app.setSession({
      ...createMockSession(),
      deadlines: {
        load: () =>
          Promise.resolve([
            {
              at: now - 3_600_000,
              title: "Дедлайн",
              headerLabel: "Загрузка со штрафом 0.5x",
            },
          ]),
      },
    });

    render(
      <ContestAppProvider app={app} router={adapter}>
        <MemoryRouter initialEntries={["/ejudge/contests/2401/problem/1"]}>
          <DeadlineBadge />
        </MemoryRouter>
      </ContestAppProvider>,
    );

    expect(await screen.findByText("Загрузка со штрафом 0.5x")).toBeVisible();
    app.dispose();
  });
});

const publication: NonNullable<ContestSession["publication"]> = {
  subscribe: () => vi.fn(),
  snapshot: () => ({ version: 1, publishedVersion: 1 }),
  retry: () => Promise.resolve(),
  selectDeadlines: (loaded) => loaded,
};

it.each([
  ["problem/7", true, "Штраф задачи 7"],
  ["runs", true, "Штраф задачи 7"],
  ["problem/7", false, "Срок задачи 8"],
] as const)(
  "selects the header deadline on %s with publication %s",
  async (route, hasPublication, expected) => {
    const app = createContestApp({ provider: createMockProvider(), instance: TEST_INSTANCE });
    const session = createMockSession();
    const now = Date.now();
    const problems = ["7", "8"].map((id) => ({ id: problemId(id), shortName: id }));
    app.setSession({
      ...session,
      status: async () => ({ ...(await session.status()), problems }),
      ...(hasPublication && { publication }),
      variant: { load: () => Promise.resolve([problemId("7")]) },
      deadlines: {
        load: () =>
          Promise.resolve([
            {
              at: now - 1000,
              problemId: problemId("7"),
              title: "Дедлайн",
              headerLabel: "Штраф задачи 7",
            },
            {
              at: now + 60_000,
              problemId: problemId("8"),
              title: "Дедлайн",
              headerLabel: "Срок задачи 8",
            },
          ]),
      },
    });
    render(
      <ContestAppProvider app={app} router={adapter}>
        <MemoryRouter initialEntries={[`/ejudge/contests/2401/${route}`]}>
          <DeadlineBadge />
        </MemoryRouter>
      </ContestAppProvider>,
    );
    expect(await screen.findByText(expected)).toBeVisible();
    app.dispose();
  },
);

it.each([
  [false, "До 26 декабря, 00:30 МСК"],
  [true, "до 26 дек, 00:30 МСК"],
] as const)("uses the course date in the header (compact: %s)", async (compact, expected) => {
  const app = createContestApp({ provider: createMockProvider(), instance: TEST_INSTANCE });
  const note: DeadlineNote = {
    at: Date.now() + 2 * 86_400_000,
    title: "Дедлайн",
    formatDate: (style) => (style === "short" ? "26 дек, 00:30 МСК" : "26 декабря, 00:30 МСК"),
  };
  app.setSession({ ...createMockSession(), deadlines: { load: () => Promise.resolve([note]) } });
  render(
    <ContestAppProvider app={app} router={adapter}>
      <MemoryRouter initialEntries={["/ejudge/contests/2401/problem/1"]}>
        <DeadlineBadge compact={compact} />
      </MemoryRouter>
    </ContestAppProvider>,
  );
  expect(await screen.findByText(expected)).toBeVisible();
  app.dispose();
});
