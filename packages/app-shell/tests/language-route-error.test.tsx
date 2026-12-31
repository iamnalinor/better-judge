// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, expect, test } from "vitest";

import { LanguageProvider, LanguageSwitcher } from "../src/language.tsx";
import { RouteError } from "../src/route-error.tsx";

afterEach(cleanup);

test("LanguageSwitcher closes on Shift+Tab back to the trigger", async () => {
  const user = userEvent.setup();
  render(
    <LanguageProvider locale="en" onChange={() => undefined}>
      <LanguageSwitcher />
    </LanguageProvider>,
  );
  const trigger = screen.getByRole("button", { name: "Interface language: English" });
  await user.click(trigger);
  expect(trigger.getAttribute("aria-expanded")).toBe("true");
  expect(document.activeElement).toBe(screen.getByRole("menuitemradio", { name: "English" }));

  await user.keyboard("{Shift>}{Tab}{/Shift}");
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  expect(screen.queryByRole("menu")).toBeNull();
});

test("RouteError uses the active locale redaction mask in both summary and stack", async () => {
  const error = new Error("Request failed password=fixture-pass");
  Object.defineProperty(error, "stack", {
    value:
      "Error: Request failed password=fixture-pass\n    at fetch (https://judge.example/?SID=fixture-sid:1:1)",
  });
  const router = createMemoryRouter(
    [
      {
        path: "/",
        loader: () => {
          throw error;
        },
        element: null,
        errorElement: <RouteError header={null} />,
      },
    ],
    { initialEntries: ["/"] },
  );
  render(
    <LanguageProvider locale="en" onChange={() => undefined}>
      <RouterProvider router={router} />
    </LanguageProvider>,
  );
  expect(await screen.findByText(/password=\[redacted\]/u)).toBeTruthy();
  await userEvent.setup().click(screen.getByText("Details"));
  expect(screen.getByText(/SID=\[redacted\]/u)).toBeTruthy();
  expect(document.body.textContent).not.toContain("[скрыто]");
  expect(document.body.textContent).not.toContain("fixture-");
});
