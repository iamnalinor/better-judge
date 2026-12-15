// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

vi.mock("@better-judge/runner", () => {
  throw new Error("Synthetic runner chunk unavailable");
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it("renders the live login while the runner module is unavailable", async () => {
  vi.stubGlobal("isBjLiveEnabled", true);
  vi.stubGlobal("isBjLocalSeed", false);
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("No network in this test")));
  globalThis.history.replaceState(null, "", "/login?provider=ejudge&target=3.14.0&contest_id=1");
  const root = document.createElement("div");
  root.id = "root";
  document.body.append(root);

  await import("../src/main.tsx");

  expect(await screen.findByRole("button", { name: "Войти" })).toBeVisible();
});
