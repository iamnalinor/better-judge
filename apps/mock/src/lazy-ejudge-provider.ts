import type { createEjudgeProvider } from "@better-judge/provider-ejudge";

type EjudgeProvider = ReturnType<typeof createEjudgeProvider>;
type MockProvider = Pick<
  EjudgeProvider,
  | "account"
  | "catalog"
  | "contestInfo"
  | "kind"
  | "login"
  | "probe"
  | "restoreSession"
  | "transport"
>;

/** Load the participant HTML parser with the first eJudge request, sharing one profile cache. */
export const createLazyEjudgeProvider = (
  options: Parameters<typeof createEjudgeProvider>[0],
): MockProvider => {
  let provider: EjudgeProvider | undefined;
  const load = async (): Promise<EjudgeProvider> => {
    const { createEjudgeProvider: create } = await import("@better-judge/provider-ejudge");
    provider ??= create(options);
    return provider;
  };
  return {
    kind: "ejudge",
    transport: options.transport,
    account: {
      login: async (...args) => {
        const active = await load();
        return await active.account.login(...args);
      },
      restore: async (...args) => {
        const active = await load();
        return await active.account.restore?.(...args);
      },
    },
    catalog: async (...args) => {
      const active = await load();
      return await active.catalog(...args);
    },
    probe: async (...args) => {
      const active = await load();
      return await active.probe(...args);
    },
    contestInfo: async (...args) => {
      const active = await load();
      return await active.contestInfo(...args);
    },
    login: async (...args) => {
      const active = await load();
      return await active.login(...args);
    },
    restoreSession: async (...args) => {
      const active = await load();
      return await active.restoreSession(...args);
    },
  };
};
