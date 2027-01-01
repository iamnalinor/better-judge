import { render, screen } from "@testing-library/react";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { providerError, type SanitizedHtml, type Statement } from "@better-judge/contract";

import { en } from "../src/english.ts";
import { type Messages, MessagesContext, ru } from "../src/i18n/messages.ts";
import { loadKatex } from "../src/kit/display/katex-loader.ts";
import { MarkdownStatementBody } from "../src/screens/workspace/statement/markdown-view.tsx";
import {
  bindHtmlContainerAttachments,
  extractAttachmentFile,
  isSafeExternalHref,
} from "../src/screens/workspace/statement/statement-attachments.ts";
import {
  renderMathInHtmlContainer,
  StatementBody,
} from "../src/screens/workspace/statement/statement-body.tsx";
import { TEST_INSTANCE } from "./support/mock-provider.ts";

const NON_BREAKING_SPACE = "\u{00A0}";

beforeAll(async () => {
  await loadKatex();
});

const fragment = (markup: string): ParentNode => {
  const template = document.createElement("template");
  template.innerHTML = markup;
  return template.content;
};

/** Replaces the object URL API missing in jsdom; every created URL gets its own name. */
const stubObjectUrls = () => {
  const originals = ["createObjectURL", "revokeObjectURL"].map(
    (name) => [name, Object.getOwnPropertyDescriptor(URL, name)] as const,
  );
  let created = 0;
  const nextUrl = (): string => {
    created += 1;
    return `blob:created-${created}`;
  };
  const revoke = vi.fn();
  Object.defineProperties(URL, {
    createObjectURL: { configurable: true, value: vi.fn(nextUrl) },
    revokeObjectURL: { configurable: true, value: revoke },
  });
  return {
    revoke,
    restore: () => {
      for (const [name, descriptor] of originals) {
        if (descriptor === undefined) {
          Reflect.deleteProperty(URL, name);
        } else {
          Object.defineProperty(URL, name, descriptor);
        }
      }
    },
  };
};

const noteAfter = (element: Element): string | undefined => element.nextElementSibling?.textContent;

describe("statement attachments", () => {
  it("keeps the browser on the site when a link tries to leave it", () => {
    expect(isSafeExternalHref("/get-file/a.png")).toBe(true);
    expect(isSafeExternalHref("/statement/rules.html")).toBe(true);
    expect(isSafeExternalHref("https://example.com/rules")).toBe(true);
    // A backslash is a path separator for the browser, so this is a protocol-relative URL.
    expect(isSafeExternalHref("/\\evil.example")).toBe(false);
    expect(isSafeExternalHref("//evil.example")).toBe(false);
    expect(isSafeExternalHref("javascript:alert(1)")).toBe(false);
  });

  it("writes the reason as text next to an attachment that failed to load", async () => {
    const container = fragment(
      '<img src="get-file/pic.png" /><img src="get-file/schema.png" alt="схема" /><p><a href="get-file/data.zip" title="архив">данные</a></p>',
    );
    const elements = [...container.querySelectorAll<HTMLElement>("img, a")];
    const [picture, schema, link] = elements;
    const load = vi.fn(() =>
      Promise.reject(providerError({ kind: "forbidden", retryable: false }, null)),
    );

    const { cleanup } = bindHtmlContainerAttachments(container, load);

    // Every element is followed by a visible note naming its file and the reason.
    const REASON = /^Не удалось загрузить (\S+): .+/u;
    await vi.waitFor(() => {
      const files = elements.map((element) => REASON.exec(noteAfter(element) ?? "")?.[1]);
      expect(files).toEqual(["pic.png", "schema.png", "data.zip"]);
    });
    // The raw get-file URL is never requested: the attribute stays absent and the element is
    // marked as failed. The statement's own alt and title stay as written.
    expect(
      elements.map((element) => element.getAttribute("src") ?? element.getAttribute("href")),
    ).toEqual([null, null, null]);
    expect(elements.map((element) => element.dataset["bjAttachmentState"] ?? null)).toEqual([
      "failed",
      "failed",
      "failed",
    ]);
    expect(picture?.getAttribute("alt")).toBeNull();
    expect(schema?.getAttribute("alt")).toBe("схема");
    expect(link?.getAttribute("title")).toBe("архив");
    expect(picture?.getAttribute("title")).toBeNull();
    cleanup();
  });

  it("shows nothing from the previous loader while the same attachment loads again", async () => {
    const urls = stubObjectUrls();
    const second = Promise.withResolvers<Blob>();
    const secondLoader = vi.fn(() => second.promise);
    const body = "![схема](get-file/pic.png)";
    const view = render(
      <MarkdownStatementBody body={body} loadAttachment={() => Promise.resolve(new Blob())} />,
    );
    expect(await view.findByRole("img", { name: "схема" })).toHaveAttribute(
      "src",
      "blob:created-1",
    );

    view.rerender(<MarkdownStatementBody body={body} loadAttachment={secondLoader} />);

    // The first URL is revoked together with the previous loader: it is not shown while the
    // new one is still loading.
    expect(urls.revoke).toHaveBeenCalledWith("blob:created-1");
    expect(view.queryByRole("img", { name: "схема" })).toBeNull();
    expect(secondLoader).toHaveBeenCalledWith("pic.png", expect.any(AbortSignal));

    second.resolve(new Blob());
    expect(await view.findByRole("img", { name: "схема" })).toHaveAttribute(
      "src",
      "blob:created-2",
    );
    urls.restore();
  });

  it("leaves attachments untouched when the statement goes away before they load", async () => {
    const container = fragment('<img src="get-file/pic.png" />');
    const picture = container.querySelector("img");
    const pending = Promise.withResolvers<Blob>();

    const { cleanup } = bindHtmlContainerAttachments(container, () => pending.promise);
    cleanup();
    pending.reject(providerError({ kind: "offline", retryable: true }, null));
    await Promise.allSettled([pending.promise]);

    expect(picture?.hasAttribute("data-bj-attachment-state")).toBe(false);
    expect(picture?.getAttribute("title")).toBeNull();
    expect(picture?.getAttribute("src")).toBeNull();
    expect(picture?.nextElementSibling).toBeNull();
  });

  it("extracts attachment filenames from numeric eJudge get-file action URLs", () => {
    const proxy = { origin: globalThis.origin, entryPath: "/ejudge/cgi-bin/new-client" };
    const download = "/cgi-bin/new-client?prob_id=4&action=194&file=diagram.png";
    const live = { ...proxy, entryPath: "/ejudge/3.14.0/cgi-bin/new-client" };
    expect(extractAttachmentFile(proxy.origin + download, proxy)).toBe("diagram.png");
    expect(extractAttachmentFile(proxy.origin + download, live)).toBe("diagram.png");
    expect(extractAttachmentFile(TEST_INSTANCE.origin + download, live)).toBeNull();
    expect(extractAttachmentFile(`/ejudge/3.10.3${download}`, live)).toBeNull();
    expect(
      extractAttachmentFile(download, { ...live, entryPath: "/ejudge/other/cgi-bin/new-client" }),
    ).toBe("diagram.png");
    expect(
      extractAttachmentFile(download, { ...live, entryPath: "/ejudge/other/cgi-bin/other-client" }),
    ).toBeNull();
    expect(extractAttachmentFile(TEST_INSTANCE.origin + download, proxy)).toBeNull();
    expect(extractAttachmentFile(TEST_INSTANCE.origin + download, TEST_INSTANCE)).toBe(
      "diagram.png",
    );
    expect(
      extractAttachmentFile(
        "/cgi-bin/new-client?action=get-file&filename=graph.svg",
        TEST_INSTANCE,
      ),
    ).toBe("graph.svg");
  });
});

it.each([
  ["Input", "Output"],
  ["Входные данные", "Результат работы"],
  [`Входные${NON_BREAKING_SPACE}данные`, "Результат\nработы"],
])("renders %s and separate samples as copyable cards without duplicates", (input, output) => {
  render(
    <StatementBody
      statement={{
        format: "html",
        body: (`<h4>${input}</h4><pre>1 2</pre><h4>${output}</h4><pre>3</pre>` +
          "<p>Пояснение к примеру.</p><pre>Обычный блок кода</pre>") as SanitizedHtml,
        samples: [
          { input: "1 2", expected: "3" },
          { input: "31 19", expected: "50" },
        ],
      }}
    />,
  );
  expect(screen.getAllByRole("button", { name: "Скопировать ввод" })).toHaveLength(2);
  expect(screen.getAllByRole("button", { name: "Скопировать вывод" })).toHaveLength(2);
  const inlineInput = screen.getByText("1 2");
  const inlineOutput = screen.getByText("3");
  const note = screen.getByText("Пояснение к примеру.");
  expect(inlineInput).toBeVisible();
  expect(inlineOutput).toBeVisible();
  expect(inlineOutput.compareDocumentPosition(note)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  expect(screen.getByText("Обычный блок кода").localName).toBe("pre");
  expect(screen.getByText("31 19")).toBeVisible();
  expect(screen.getByText("50")).toBeVisible();
});

describe("statement rendering", () => {
  it("routes normalized attachment URLs through the loader only for the configured instance", async () => {
    const entry = new URL(TEST_INSTANCE.entryPath, TEST_INSTANCE.origin);
    const image = new URL("get-file/plot%201.png", entry);
    const container = fragment(
      `<img src="${image.href}"><a href="${entry.href}?action=get-file&amp;file=test.zip">zip</a>
      <a href="https://elsewhere.test/cgi-bin/get-file/a.zip">external</a>
      <a href="https://elsewhere.test/cgi-bin/new-client?action=get-file&amp;file=other">external CGI</a>
      <a href="${entry.origin}/archive/get-file/data.zip">archive</a>`,
    );
    const load = vi.fn((file: string) => Promise.resolve(new Blob([file])));
    const urls = stubObjectUrls();
    const { cleanup } = bindHtmlContainerAttachments(container, load, { instance: TEST_INSTANCE });
    try {
      expect(load.mock.calls.map(([file]) => file)).toEqual(["plot 1.png", "test.zip"]);
      await vi.waitFor(() => {
        expect(container.querySelector("img")?.getAttribute("src")).toBe("blob:created-1");
        expect(container.querySelector("a")?.getAttribute("download")).toBe("test.zip");
      });
    } finally {
      cleanup();
      urls.restore();
    }
  });

  it("names a failed Markdown file alongside its label and gives the reason", async () => {
    const view = render(
      <MarkdownStatementBody
        body="[архив](get-file/data.zip) ![схема](get-file/pic.png)"
        loadAttachment={() =>
          Promise.reject(providerError({ kind: "forbidden", retryable: false }, null))
        }
      />,
    );
    expect(await view.findByText(/Не удалось загрузить data.zip.*Доступ запрещён/u)).toBeVisible();
    expect(view.getByText("архив")).toBeVisible();
    expect(await view.findByText(/Не удалось загрузить pic.png.*Доступ запрещён/u)).toBeVisible();
    expect(view.getByText("схема")).toBeVisible();
    expect(view.queryByRole("link")).toBeNull();
  });

  it("typesets a single inline or display token but leaves code and plain text intact", () => {
    const container = document.createElement("section");
    container.innerHTML = "<p>$x^2$</p><p>$$y$$</p><code>$x$</code><p>5$</p>";
    renderMathInHtmlContainer(container);
    expect(container.querySelector(":scope .math-inline .katex")).not.toBeNull();
    expect(container.querySelector(":scope .math-display .katex-display")).not.toBeNull();
    expect(container.querySelector("code")?.textContent).toBe("$x$");
    expect(container.lastElementChild?.textContent).toBe("5$");
  });

  it("keeps loaded HTML attachments and re-translates failed ones in place on language switch", async () => {
    const urls = stubObjectUrls();
    const load = vi.fn((file: string) =>
      file === "ok.png"
        ? Promise.resolve(new Blob(["img"]))
        : Promise.reject(providerError({ kind: "forbidden", retryable: false }, null)),
    );
    const statement: Statement = {
      format: "html",
      body: '<p><img src="get-file/ok.png" alt="ok" /><img src="get-file/bad.png" alt="bad" /></p>' as SanitizedHtml,
    };
    const tree = (m: Messages) => (
      <MessagesContext value={m}>
        <StatementBody loadAttachment={load} statement={statement} />
      </MessagesContext>
    );
    const view = render(tree(ru));
    try {
      await vi.waitFor(() => {
        expect(view.getByRole("img", { name: "ok" })).toHaveAttribute("src", "blob:created-1");
        expect(view.getByText(/Не удалось загрузить bad\.png.*Доступ запрещён/u)).toBeVisible();
      });
      expect(load).toHaveBeenCalledTimes(2);
      view.rerender(tree(en));
      expect(load).toHaveBeenCalledTimes(2);
      expect(urls.revoke).not.toHaveBeenCalled();
      expect(view.getByRole("img", { name: "ok" })).toHaveAttribute("src", "blob:created-1");
      expect(view.getByText(/Couldn't load bad\.png.*Access denied/u)).toBeVisible();
    } finally {
      view.unmount();
      urls.restore();
    }
  });
});

it.each(["html", "markdown"] as const)("styles only ordinary %s statement emphasis", (format) => {
  const ordinary = "Italic words";
  const code = "binary";
  const statement: Statement =
    format === "html"
      ? {
          format,
          body: "<p>Outside <i>Italic <em>words</em> <code>binary</code> $x$</i> <var>n</var></p>" as SanitizedHtml,
        }
      : { format, body: "Outside *Italic **words** `binary` $x$*" };
  const { container } = render(<StatementBody statement={statement} />);
  const emphasis = container.querySelector("i, em");
  expect(emphasis).toHaveTextContent(ordinary);
  expect(
    [...container.querySelectorAll(".bj-statement-italic-word")].map((span) => span.textContent),
  ).toEqual(format === "html" ? ["Italic", "words", "n"] : ["Italic", "words"]);
  expect(
    container.querySelector(":scope .bj-statement-italic-word .bj-statement-italic-word"),
  ).toBeNull();
  expect(container.querySelector("code")).toHaveTextContent(code);
  expect(
    container.querySelector(
      ":scope code .bj-statement-italic-word, :scope .katex .bj-statement-italic-word",
    ),
  ).toBeNull();
  expect(container.querySelector(".katex")).toBeInTheDocument();
});
