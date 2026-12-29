import { act, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

import { useStandingsPins } from "../src/screens/standings/standings-pins.ts";

const Table = ({ position = 0 }: { position?: number }) => {
  const { tableRef, headRef, meRef, headPin, pin } = useStandingsPins(
    600,
    Array.from({ length: 5 }, (_, index) => ({ isCurrentUser: position === index })),
  );
  return (
    <main>
      <header data-site-header="">Course</header>
      <div ref={tableRef}>
        <div ref={headRef}>Tasks</div>
        <div ref={meRef}>Student</div>
      </div>
      <output>
        {headPin?.top} / {pin?.top}
      </output>
    </main>
  );
};

const observeSizes = () => {
  const callbacks = new Set<() => void>();
  class Observer {
    readonly notify: () => void;

    constructor(notify: () => void) {
      this.notify = notify;
    }

    observe(element: HTMLElement) {
      if (Object.hasOwn(element.dataset, "siteHeader")) {
        callbacks.add(this.notify);
      }
    }

    disconnect() {
      callbacks.delete(this.notify);
    }
  }
  vi.stubGlobal("ResizeObserver", Observer);
  return callbacks;
};

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("a late deadline moves both fixed copies without scrolling or resizing the window", () => {
  vi.useFakeTimers();
  const callbacks = observeSizes();
  const { unmount, rerender } = render(<Table />);
  const header = screen.getByText("Course");
  const head = screen.getByText("Tasks");
  const table = head.parentElement ?? head;
  const height = vi.spyOn(header, "getBoundingClientRect");
  vi.spyOn(table, "getBoundingClientRect").mockReturnValue(new DOMRect(0, -50, 320, 900));
  vi.spyOn(head, "getBoundingClientRect").mockReturnValue(new DOMRect(0, -50, 320, 24));
  const resize = (pixels: number) => {
    height.mockReturnValue(new DOMRect(0, 0, 320, pixels));
    act(() => {
      for (const notify of callbacks) {
        notify();
      }
    });
    act(() => {
      vi.advanceTimersToNextFrame();
    });
  };
  resize(48);
  expect(screen.getByText("48 / 72")).toBeInTheDocument();
  resize(80);
  expect(screen.getByText("80 / 104")).toBeInTheDocument();
  vi.spyOn(screen.getByText("Student"), "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 180, 320, 24),
  );
  rerender(<Table position={4} />);
  act(() => {
    vi.advanceTimersToNextFrame();
  });
  expect(screen.getByText("80 /")).toBeInTheDocument();
  unmount();
  expect(callbacks.size).toBe(0);
});
