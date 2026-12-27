// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createBrowserRouter, createHashRouter, RouterProvider } from "react-router";
import { expect, test, vi } from "vitest";

import { AppFrame } from "@better-judge/app-shell";

vi.mock("../../../packages/app-shell/src/app-header.tsx", () => ({
  HeaderBar: () => null,
  LoginHeader: () => null,
}));

test.each([
  ["/app.html#/contests/7", createHashRouter],
  ["/contests/7", createBrowserRouter],
] as const)("skipping to the content preserves %s", async (path, createRouter) => {
  const user = userEvent.setup();
  history.replaceState(null, "", path);
  const href = location.href;
  const router = createRouter([{ path: "*", element: <AppFrame contestId="7">Problem</AppFrame> }]);
  const view = render(<RouterProvider router={router} />);
  try {
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("link"));
    await user.keyboard("{Enter}");
    expect(document.activeElement).toHaveProperty("id", "main-content");
    expect(location.href).toBe(href);
    expect(router.state.location.pathname).toBe("/contests/7");
  } finally {
    view.unmount();
    router.dispose();
  }
});
