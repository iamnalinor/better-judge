import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type JSX, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type * as MonacoLoaderModule from "../src/editor/monaco-loader.ts";
import type { MonacoApi } from "../src/editor/monaco-loader.ts";

import { createFakeMonaco, type FakeMonacoControls } from "./support/mock-monaco.ts";

const loaderHarness = {
  deferred: Promise.withResolvers<MonacoApi>(),
};

vi.mock("../src/editor/monaco-loader.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof MonacoLoaderModule>();
  return {
    ...actual,
    loadMonaco: () => loaderHarness.deferred.promise,
  };
});

const { CodeEditor } = await import("@better-judge/ui/editor");

const ControlledEditorHarness = ({
  initialValue = "",
  language = "cpp",
  readOnly = false,
}: {
  readonly initialValue?: string;
  readonly language?: string;
  readonly readOnly?: boolean;
}): JSX.Element => {
  const [value, setValue] = useState(initialValue);
  return (
    <div>
      <CodeEditor
        ariaLabel="Код решения"
        language={language}
        onChange={setValue}
        readOnly={readOnly}
        value={value}
      />
      <div data-testid="current-value">{value}</div>
    </div>
  );
};

describe("CodeEditor", () => {
  let fake: FakeMonacoControls;

  beforeEach(() => {
    loaderHarness.deferred = Promise.withResolvers<MonacoApi>();
    fake = createFakeMonaco();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders an editable textarea fallback, preserves typed text and caret on Monaco handoff, and disposes cleanly", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<ControlledEditorHarness initialValue="int " language="cpp" />);

    const textarea = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Код решения" });
    expect(textarea).toHaveValue("int ");
    expect(textarea.style.paddingLeft).toBe("calc(12px + round(3ch, 1px))");

    await user.click(textarea);
    await user.type(textarea, "x = 1;");
    expect(screen.getByTestId("current-value")).toHaveTextContent("int x = 1;");
    textarea.setSelectionRange(4, 4);

    act(() => {
      loaderHarness.deferred.resolve(fake.api);
    });

    await waitFor(() => {
      expect(fake.createEditor).toHaveBeenCalledTimes(1);
    });

    expect(screen.queryByRole("textbox", { name: "Код решения" })).not.toBeInTheDocument();
    expect(fake.createModel).toHaveBeenCalledWith("int x = 1;", "cpp");
    expect(fake.lastEditor()?.lastSelection()).toEqual({
      selectionStartLineNumber: 1,
      selectionStartColumn: 5,
      positionLineNumber: 1,
      positionColumn: 5,
    });
    expect(fake.lastEditor()?.focus).toHaveBeenCalledTimes(1);

    // Edits made inside Monaco propagate back to onChange.
    act(() => {
      fake.lastModel()?.setValueFromUser("int x = 2;");
    });
    expect(screen.getByTestId("current-value")).toHaveTextContent("int x = 2;");

    const editor = fake.lastEditor();
    const model = fake.lastModel();
    unmount();
    expect(editor?.dispose).toHaveBeenCalledTimes(1);
    expect(model?.dispose).toHaveBeenCalledTimes(1);
  });

  it("transfers input and selection changed after the loader resolves but before the switch commits", async () => {
    render(<ControlledEditorHarness initialValue="abc" />);
    const textarea = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Код решения" });
    textarea.focus();
    textarea.setSelectionRange(1, 1);
    await act(async () => {
      loaderHarness.deferred.resolve(fake.api);
      await loaderHarness.deferred.promise;
      fireEvent.change(textarea, { target: { value: "abcd" } });
      textarea.setSelectionRange(4, 4);
    });
    expect(fake.lastModel()?.getValue()).toBe("abcd");
    expect(fake.lastEditor()?.lastSelection()?.positionColumn).toBe(5);
    expect(fake.lastEditor()?.focus).toHaveBeenCalledOnce();
  });

  it("delivers model changes only to their own editor", async () => {
    const first = vi.fn();
    const second = vi.fn();
    render(
      <>
        <CodeEditor ariaLabel="A" language="c" onChange={first} value="a" />
        <CodeEditor ariaLabel="B" language="c" onChange={second} value="b" />
      </>,
    );
    await act(async () => {
      loaderHarness.deferred.resolve(fake.api);
      await loaderHarness.deferred.promise;
    });
    fake.lastModel()?.setValueFromUser("updated");
    expect(second).toHaveBeenCalledWith("updated");
    expect(first).not.toHaveBeenCalled();
  });

  it("unmounts safely while Monaco is still loading without leaking editor or model instances", async () => {
    const { unmount } = render(
      <CodeEditor ariaLabel="Код решения" language="python" onChange={vi.fn()} value="print(1)" />,
    );

    unmount();

    act(() => {
      loaderHarness.deferred.resolve(fake.api);
    });
    await Promise.resolve();

    expect(fake.createModel).not.toHaveBeenCalled();
    expect(fake.createEditor).not.toHaveBeenCalled();
  });

  it("changes wrapping, scrolling and height without replacing Monaco", async () => {
    const props = { ariaLabel: "Код", language: "c", onChange: vi.fn(), value: "code" };
    const { container, rerender } = render(<CodeEditor {...props} />);
    await act(async () => {
      loaderHarness.deferred.resolve(fake.api);
      await loaderHarness.deferred.promise;
    });
    const dispose = vi.fn();
    const editor = fake.lastEditor();
    if (editor === null) {
      throw new Error("Missing editor");
    }
    Object.assign(editor, {
      getContentHeight: vi.fn().mockReturnValueOnce(400).mockReturnValue(510),
      onDidContentSizeChange: () => ({ dispose }),
      onDidChangeModel: () => ({ dispose }),
    });
    rerender(<CodeEditor {...props} embedded />);
    expect(container.firstElementChild).toHaveStyle({ height: "404px" });
    expect(editor.updateOptions).toHaveBeenLastCalledWith(
      expect.objectContaining({
        wordWrap: "on",
        scrollbar: expect.objectContaining({ vertical: "hidden" }),
      }),
    );
    rerender(<CodeEditor {...props} />);
    expect(dispose).toHaveBeenCalledTimes(2);
    expect(editor.updateOptions).toHaveBeenLastCalledWith(
      expect.objectContaining({
        wordWrap: "off",
        scrollbar: expect.objectContaining({ vertical: "auto" }),
      }),
    );
    expect(container.firstElementChild).not.toHaveStyle({ height: "404px" });
    rerender(<CodeEditor {...props} embedded />);
    expect(container.firstElementChild).toHaveStyle({ height: "514px" });
    expect(fake.createEditor).toHaveBeenCalledOnce();
    expect(fake.createModel).toHaveBeenCalledOnce();
  });

  it("updates language and readOnly options after Monaco mounts", async () => {
    const { rerender } = render(
      <CodeEditor ariaLabel="Код решения" language="c" onChange={vi.fn()} value="int main(){}" />,
    );

    act(() => {
      loaderHarness.deferred.resolve(fake.api);
    });

    await waitFor(() => {
      expect(fake.createEditor).toHaveBeenCalledTimes(1);
    });

    rerender(
      <CodeEditor
        ariaLabel="Только чтение"
        language="python"
        onChange={vi.fn()}
        readOnly
        value="print(42)"
      />,
    );

    expect(fake.setModelLanguage).toHaveBeenCalledWith(fake.lastModel(), "python");
    expect(fake.lastModel()?.getValue()).toBe("print(42)");
    expect(fake.lastEditor()?.updateOptions).toHaveBeenCalledWith({
      readOnly: true,
      ariaLabel: "Только чтение",
    });
  });

  it("keeps the fallback textarea usable and shows the concrete error when Monaco fails to load", async () => {
    render(<ControlledEditorHarness initialValue="hello" language="cpp" />);

    act(() => {
      loaderHarness.deferred.reject(new Error("chunk 404"));
    });

    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent("chunk 404");
    });
    expect(screen.getByRole("textbox", { name: "Код решения" })).toHaveValue("hello");
  });

  it("copies the cleaned load failure and keeps the code entered while waiting", async () => {
    const user = userEvent.setup();
    render(<ControlledEditorHarness />);
    const editor = screen.getByRole("textbox");
    await user.type(editor, "int x;");
    loaderHarness.deferred.reject(new Error("load monaco.js failed\nSID=demo"));
    const line = "Редактор работает в базовом режиме: Error: load monaco.js failed";
    expect((await screen.findByRole("status")).textContent).toBe(line);
    await user.click(screen.getByRole("button", { name: "Скопировать ошибку" }));
    expect(await navigator.clipboard.readText()).toBe(line);
    expect(screen.getByRole("textbox")).toBe(editor);
    expect(editor).toHaveValue("int x;");
  });

  it("re-applies theme on host data-theme change and unsubscribes on unmount", async () => {
    const removeListener = vi.fn();
    vi.stubGlobal("matchMedia", (query: string) => ({
      addEventListener: vi.fn(),
      matches: false,
      media: query,
      removeEventListener: removeListener,
    }));

    const { unmount } = render(
      <CodeEditor ariaLabel="Код решения" language="cpp" onChange={vi.fn()} value="" />,
    );

    act(() => {
      loaderHarness.deferred.resolve(fake.api);
    });

    await waitFor(() => {
      expect(fake.defineTheme).toHaveBeenCalledTimes(1);
    });

    document.documentElement.dataset["theme"] = "dark";
    await waitFor(() => {
      expect(fake.defineTheme).toHaveBeenCalledTimes(2);
    });

    unmount();
    expect(removeListener).toHaveBeenCalledTimes(1);

    document.documentElement.dataset["theme"] = "light";
    await Promise.resolve();
    expect(fake.defineTheme).toHaveBeenCalledTimes(2);
    delete document.documentElement.dataset["theme"];
  });

  it.each([
    { eol: "\n", direction: "backward", anchor: [3, 3], active: [2, 2] },
    { eol: "\r\n", direction: "backward", anchor: [3, 3], active: [2, 2] },
    { eol: "\r\n", direction: "forward", anchor: [2, 2], active: [3, 3] },
  ] as const)(
    "reveals the visible editor at the active end of a $direction selection with $eol",
    async ({ eol, direction, anchor, active }) => {
      const user = userEvent.setup();
      const hostHiddenAtFocus: boolean[] = [];
      const hostHiddenAtSelection: boolean[] = [];
      const textareaPresentAtFocus: boolean[] = [];
      fake = createFakeMonaco({
        onSetSelection: (host) => {
          hostHiddenAtSelection.push(host.classList.contains("hidden"));
        },
        onFocus: (host) => {
          hostHiddenAtFocus.push(host.classList.contains("hidden"));
          textareaPresentAtFocus.push(
            screen.queryByRole("textbox", { name: "Код решения" }) !== null,
          );
        },
      });

      render(
        <ControlledEditorHarness initialValue={["abc", "def", "ghi"].join(eol)} language="cpp" />,
      );
      const textarea = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Код решения" });
      await user.click(textarea);
      textarea.setSelectionRange(5, 10, direction);

      act(() => {
        loaderHarness.deferred.resolve(fake.api);
      });

      await waitFor(() => {
        expect(fake.lastEditor()?.focus).toHaveBeenCalledTimes(1);
      });

      expect(hostHiddenAtSelection).toEqual([false]);
      expect(hostHiddenAtFocus).toEqual([false]);
      expect(textareaPresentAtFocus).toEqual([false]);
      expect(fake.lastEditor()?.lastSelection()).toEqual({
        selectionStartLineNumber: anchor[0],
        selectionStartColumn: anchor[1],
        positionLineNumber: active[0],
        positionColumn: active[1],
      });
      expect(fake.lastEditor()?.layout).toHaveBeenCalledOnce();
      expect(fake.lastEditor()?.revealPositionInCenterIfOutsideViewport).toHaveBeenCalledWith(
        { lineNumber: active[0], column: active[1] },
        fake.api.editor.ScrollType.Immediate,
      );
    },
  );

  it("does not steal focus when the fallback textarea was not focused during Monaco handoff", async () => {
    render(<ControlledEditorHarness initialValue="print(1)" language="python" />);

    act(() => {
      loaderHarness.deferred.resolve(fake.api);
    });

    await waitFor(() => {
      expect(fake.lastEditor()?.setSelection).toHaveBeenCalledTimes(1);
    });

    expect(fake.lastEditor()?.focus).not.toHaveBeenCalled();
  });

  it("disposes the created model and theme subscription if monaco.editor.create() throws", async () => {
    const removeListener = vi.fn();
    vi.stubGlobal("matchMedia", (query: string) => ({
      addEventListener: vi.fn(),
      matches: false,
      media: query,
      removeEventListener: removeListener,
    }));
    fake.createEditor.mockImplementationOnce(() => {
      throw new Error("WebGL context lost");
    });

    render(<ControlledEditorHarness initialValue="int main() {}" language="cpp" />);

    act(() => {
      loaderHarness.deferred.resolve(fake.api);
    });

    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent("WebGL context lost");
    });

    expect(fake.lastModel()?.dispose).toHaveBeenCalledTimes(1);
    expect(removeListener).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("textbox", { name: "Код решения" })).toHaveValue("int main() {}");

    // Theme observer must also be disconnected so subsequent theme changes do not trigger defineTheme.
    const callsAfterError = fake.defineTheme.mock.calls.length;
    document.documentElement.dataset["theme"] = "dark";
    await Promise.resolve();
    expect(fake.defineTheme).toHaveBeenCalledTimes(callsAfterError);
    delete document.documentElement.dataset["theme"];
  });
});
