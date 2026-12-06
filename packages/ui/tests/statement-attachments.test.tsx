import { describe, expect, it, vi } from "vitest";

import { providerError } from "@better-judge/contract";

import {
  bindHtmlContainerAttachments,
  isSafeExternalHref,
} from "../src/screens/workspace/statement/statement-attachments.ts";

const fragment = (markup: string): ParentNode => {
  const template = document.createElement("template");
  template.innerHTML = markup;
  return template.content;
};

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

  it("states the reason next to an attachment that failed to load", async () => {
    const container = fragment(
      '<img src="get-file/pic.png" /><img src="get-file/schema.png" alt="схема" /><a href="get-file/data.zip">данные</a>',
    );
    const [picture, schema, link] = [...container.querySelectorAll("img, a")];
    const load = vi.fn(() =>
      Promise.reject(providerError({ kind: "forbidden", retryable: false }, null)),
    );

    const cleanup = bindHtmlContainerAttachments(container, load);

    await vi.waitFor(() => {
      expect(link?.hasAttribute("data-bj-attachment-state")).toBe(true);
    });
    // The raw get-file URL is never requested: the attribute stays absent.
    expect(picture?.getAttribute("src")).toBeNull();
    expect(link?.getAttribute("href")).toBeNull();
    expect(picture?.getAttribute("alt")).toMatch(/^Не удалось загрузить pic\.png: /u);
    expect(picture?.getAttribute("title")).toContain("pic.png");
    expect(schema?.getAttribute("alt")).toBe("схема");
    expect(schema?.getAttribute("title")).toContain("schema.png");
    expect(link?.getAttribute("title")).toContain("data.zip");
    cleanup();
  });

  it("leaves attachments untouched when the statement goes away before they load", async () => {
    const container = fragment('<img src="get-file/pic.png" />');
    const picture = container.querySelector("img");
    const pending = Promise.withResolvers<Blob>();

    const cleanup = bindHtmlContainerAttachments(container, () => pending.promise);
    cleanup();
    pending.reject(providerError({ kind: "offline", retryable: true }, null));
    await Promise.allSettled([pending.promise]);

    expect(picture?.hasAttribute("data-bj-attachment-state")).toBe(false);
    expect(picture?.getAttribute("title")).toBeNull();
    expect(picture?.getAttribute("src")).toBeNull();
  });
});
