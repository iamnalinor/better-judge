// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { browser } from "@wxt-dev/browser";
import { afterEach, expect, test, vi } from "vitest";

import { detectLocale, LanguageSwitcher } from "@better-judge/app-shell";

import { initializeLocale, LANGUAGE_KEY, readLocale } from "../src/domain/locale.ts";
import { ExtensionLanguage } from "../src/language.tsx";
import { en } from "../src/messages-en.ts";
import { ru } from "../src/messages-ru.ts";
import { AccessButton } from "../src/permissions/access-button.tsx";
import { BrowserOperations } from "../src/permissions/browser-operations.tsx";
import { createLocalArea } from "./support/fake-browser.ts";

vi.mock("@wxt-dev/browser", async () => {
  const { createLocalArea: area } = await import("./support/fake-browser.ts");
  const storage = area({ "interface-language": "en" });
  return {
    browser: {
      permissions: { request: vi.fn().mockResolvedValue(true) },
      runtime: {
        sendMessage: vi.fn(async (message: unknown) => {
          if (
            typeof message === "object" &&
            message !== null &&
            "type" in message &&
            message.type === "interface-language" &&
            "locale" in message
          ) {
            await storage.local.set({ "interface-language": message.locale });
            return true;
          }
          return false;
        }),
      },
      storage,
    },
  };
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

test.each([
  "ru",
  "RU-ru",
  "uk-UA",
  "be",
  "kk-KZ",
  "uz-Latn-UZ",
  "ky",
  "tg",
  "hy",
  "az",
  "ka-GE",
  "tk",
])("selects Russian for %s", (language) => {
  expect(detectLocale([language, "en"])).toBe("ru");
});
test.each(["en-US", "es", "zh-Hans", "ru_RU", "foobar!", "", "und", "en-RU"])(
  "uses English for %s, regardless of secondary preferences",
  (language) => {
    expect(detectLocale([language, "ru"])).toBe("en");
  },
);
test("initializes once and keeps only the chosen language code", async () => {
  expect(detectLocale([])).toBe("en");
  const area = createLocalArea({ [LANGUAGE_KEY]: "invalid" });
  const api = { storage: area };
  const languages = vi.spyOn(navigator, "languages", "get").mockReturnValue(["uk"]);
  await initializeLocale(api);
  languages.mockReturnValue(["en"]);
  await initializeLocale(api);
  expect(await readLocale(api)).toBe("ru");
  expect(area.saved.get(LANGUAGE_KEY)).toBe("ru");
});
test("both extension catalogs have exactly the same fields", () => {
  expect(new Set(Object.keys(en))).toEqual(new Set(Object.keys(ru)));
});
test("the keyboard menu persists the choice, updates a second surface and preserves input and focus", async () => {
  const user = userEvent.setup();
  const first = render(
    <ExtensionLanguage>
      <LanguageSwitcher />
      <input aria-label="draft" />
    </ExtensionLanguage>,
  );
  const second = render(
    <ExtensionLanguage>
      <LanguageSwitcher />
    </ExtensionLanguage>,
  );
  const trigger = await within(first.container).findByRole("button", {
    name: "Interface language: English",
  });
  const draft = screen.getByRole("textbox");
  await user.type(draft, "my code");
  await user.click(trigger);
  expect(screen.getAllByRole("menuitemradio")).toHaveLength(2);
  expect(screen.getByRole("menuitemradio", { name: "English", checked: true })).toBe(
    document.activeElement,
  );
  expect(screen.getByRole("menuitemradio", { name: "Русский" })).toBeTruthy();
  await user.keyboard("{ArrowDown}{Enter}");
  expect(document.activeElement).toBe(trigger);
  expect(
    await within(second.container).findByRole("button", { name: "Язык интерфейса: Русский" }),
  ).toBeTruthy();
  expect(document.documentElement.lang).toBe("ru");
  expect(await browser.storage.local.get(LANGUAGE_KEY)).toEqual({ [LANGUAGE_KEY]: "ru" });
  expect(screen.getByRole("textbox")).toBe(draft);
  expect(draft).toHaveProperty("value", "my code");
  await user.click(trigger);
  expect(screen.getByRole("menuitemradio", { name: "English" })).toBeTruthy();
  expect(screen.getByRole("menuitemradio", { name: "Русский", checked: true })).toBeTruthy();
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("menu")).toBeNull();
  expect(document.activeElement).toBe(trigger);
});

test("AccessButton errors re-translate on language switch and clear after retry", async () => {
  const user = userEvent.setup();
  await browser.storage.local.set({ [LANGUAGE_KEY]: "en" });
  const onDecision = vi
    .fn<() => Promise<void>>()
    .mockRejectedValueOnce(new Error("token=secret123"))
    .mockResolvedValueOnce(undefined);
  render(
    <ExtensionLanguage>
      <LanguageSwitcher />
      <BrowserOperations>
        <AccessButton
          instance={{ origin: "https://judge.example", entryPath: "/cgi-bin/new-client" }}
          onDecision={onDecision}
        >
          Connect
        </AccessButton>
      </BrowserOperations>
    </ExtensionLanguage>,
  );

  await user.click(await screen.findByRole("button", { name: "Connect" }));
  expect(
    await screen.findByText(/Couldn't connect to judge\.example:.*\[redacted\]/u),
  ).toBeTruthy();

  await user.click(screen.getByRole("button", { name: "Interface language: English" }));
  await user.click(screen.getByRole("menuitemradio", { name: "Русский" }));
  expect(
    await screen.findByText(/Не удалось подключиться к judge\.example:.*\[скрыто\]/u),
  ).toBeTruthy();

  await user.click(screen.getByRole("button", { name: "Connect" }));
  await vi.waitFor(() => {
    expect(screen.queryByText(/Не удалось подключиться к judge\.example/u)).toBeNull();
  });
});

test("rolls back interface language and shows a localized error if persistence fails", async () => {
  const user = userEvent.setup();
  await browser.storage.local.set({ [LANGUAGE_KEY]: "en" });
  const sendMessage = vi
    .spyOn(browser.runtime, "sendMessage")
    .mockRejectedValueOnce(new Error("storage blocked token=fixture-secret"));
  render(
    <ExtensionLanguage>
      <LanguageSwitcher />
    </ExtensionLanguage>,
  );

  const trigger = await screen.findByRole("button", { name: "Interface language: English" });
  await user.click(trigger);
  await user.click(screen.getByRole("menuitemradio", { name: "Русский" }));

  expect(await screen.findByText(/storage blocked.*\[redacted\]/u)).toBeTruthy();
  expect(document.body.textContent).not.toContain("fixture-secret");
  expect(document.body.textContent).not.toContain("[скрыто]");
  expect(screen.getByRole("button", { name: "Interface language: English" })).toBeTruthy();
  expect(document.documentElement.lang).toBe("en");
  sendMessage.mockRestore();
});
