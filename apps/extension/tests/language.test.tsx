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
import { createLocalArea } from "./support/fake-browser.ts";

vi.mock("@wxt-dev/browser", async () => {
  const { createLocalArea: area } = await import("./support/fake-browser.ts");
  return { browser: { storage: area({ "interface-language": "en" }) } };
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
  expect(screen.getByRole("menuitemradio", { name: "Русский Russian" })).toBeTruthy();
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
  expect(screen.getByRole("menuitemradio", { name: "English Английский" })).toBeTruthy();
  expect(screen.getByRole("menuitemradio", { name: "Русский", checked: true })).toBeTruthy();
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("menu")).toBeNull();
  expect(document.activeElement).toBe(trigger);
});
