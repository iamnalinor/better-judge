import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
// @vitest-environment jsdom
import userEvent from "@testing-library/user-event";
import { useRef } from "react";
import { afterEach, expect, it } from "vitest";

import { useRouteScrollAndFocus } from "../src/route-focus.ts";

const Page = ({ heading, path }: { readonly path: string; readonly heading?: string }) => {
  const mainRef = useRef<HTMLDivElement>(null);
  useRouteScrollAndFocus(path, mainRef);
  return (
    <>
      <button type="button">Меню</button>
      <div data-testid="main" ref={mainRef} tabIndex={-1}>
        {heading !== undefined && <h1>{heading}</h1>}
      </div>
    </>
  );
};

/** Lets the frame after the navigation pass, so that the hook starts to wait for the heading. */
const nextFrame = async (): Promise<void> => {
  await new Promise((resolve) => {
    requestAnimationFrame(resolve);
  });
};

afterEach(cleanup);

it("focuses the heading that arrives after the navigation", async () => {
  const { rerender } = render(<Page path="/a" />);
  rerender(<Page path="/b" />);
  await nextFrame();
  rerender(<Page heading="B" path="/b" />);
  await waitFor(() => {
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "B" }));
  });
});

it.each(["main", "menu"])("leaves the focus that the user has moved to the %s", async (target) => {
  const { rerender } = render(<Page path="/a" />);
  rerender(<Page path="/b" />);
  await nextFrame();
  const chosen = target === "main" ? screen.getByTestId("main") : screen.getByRole("button");
  chosen.focus();
  rerender(<Page heading="B" path="/b" />);
  await nextFrame();
  expect(document.activeElement).toBe(chosen);
});

it.each(["blur", "pointer", "keyboard", "no heading"])("stops waiting after %s", async (action) => {
  const { rerender } = render(<Page path="/a" />);
  rerender(<Page path="/b" />);
  await nextFrame();
  const menu = screen.getByRole("button");
  switch (action) {
    case "blur": {
      menu.focus();
      menu.blur();

      break;
    }
    case "pointer": {
      fireEvent.pointerDown(menu);

      break;
    }
    case "keyboard": {
      fireEvent.keyDown(menu, { key: "ArrowDown" });

      break;
    }
    default: {
      const panel = document.createElement("article");
      panel.dataset["bjNoHeading"] = "";
      screen.getByTestId("main").append(panel);
      await nextFrame();
      panel.remove();
    }
  }
  rerender(<Page heading="B" path="/b" />);
  await nextFrame();
  expect(document.activeElement).toBe(document.body);
  await userEvent.setup().tab();
  expect(document.activeElement).toBe(menu);
});
