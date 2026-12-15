// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, expect, it, vi } from "vitest";

import { type Language, languageId, problemId } from "@better-judge/contract";
import { ContestAppProvider, createContestApp } from "@better-judge/ui";
import { reactRouterAdapter } from "@better-judge/ui/react-router";
import { ProblemWorkspace } from "@better-judge/ui/screens";

import { createDevAdapters } from "../src/dev-adapter.ts";
import { createDevTweaksStore } from "../src/dev-tweaks.ts";
import { createStubProvider, createStubSession, TEST_REF } from "./support/dev-contest.ts";

const mockRouterAdapter = reactRouterAdapter("");

afterEach(() => {
  vi.unstubAllGlobals();
});

const gcc: Language = {
  id: languageId("2"),
  shortName: "gcc",
  name: "GNU C 14.2.0",
  toolchain: { family: "c", kind: "gcc", version: "14.2.0" },
};
const cpp: Language = {
  id: languageId("3"),
  shortName: "g++",
  name: "GNU C++ 14.2.0",
  toolchain: { family: "cpp", kind: "gcc", version: "14.2.0" },
};
const python: Language = { id: languageId("23"), shortName: "python3", name: "Python 3" };
const languages = [gcc, cpp, python];

const sessionFor = (isLocalSeed: boolean, items = languages, title = "BJ Full") => {
  const store = createDevTweaksStore();
  store.setFeatures({ deadlines: "off" });
  const { registry } = createDevAdapters(createStubProvider(), store, isLocalSeed);
  const base = createStubSession();
  return registry.register({
    ...base,
    status: async () => ({ ...(await base.status()), title, languages: items }),
    problem: async () => ({
      ...(await base.problem(problemId("1"))),
      languages: items.map(({ id }) => id),
    }),
  });
};

it("shows BJ Full language standards in the menu and selected button, keeping compiler versions separate", async () => {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  const app = createContestApp({ provider: createStubProvider(), instance: TEST_REF.instance });
  app.setSession(sessionFor(true));
  const view = render(
    <ContestAppProvider app={app} router={mockRouterAdapter}>
      <MemoryRouter initialEntries={["/contests/1/problem/1"]}>
        <ProblemWorkspace contestId="1" problemId="1" />
      </MemoryRouter>
    </ContestAppProvider>,
  );
  const trigger = await screen.findByRole("button", { name: "Язык: C17" });
  expect(trigger.textContent).toBe("C17");
  fireEvent.click(trigger);
  expect(screen.getByRole("option", { name: "C17GCC 14.2.0" }).ariaSelected).toBe("true");
  expect(screen.getByRole("option", { name: "Python 3" })).toBeDefined();
  fireEvent.click(screen.getByRole("option", { name: "C++17G++ 14.2.0" }));
  expect(screen.getByRole("button", { name: "Язык: C++17" }).textContent).toBe("C++17");
  view.unmount();
  app.dispose();
});

it("keeps explicit standards and never infers a standard from the compiler version", async () => {
  const explicit = [
    { ...gcc, name: "C11 (GCC 14.2.0)" },
    { ...cpp, name: "C++20 (G++ 14.2.0)" },
  ];
  expect((await sessionFor(true, explicit).status()).languages).toEqual(explicit);
  expect((await sessionFor(false).status()).languages).toEqual(languages);
  expect((await sessionFor(true, languages, "Other").status()).languages).toEqual(languages);
});
