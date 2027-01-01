import {
  type BrowserContext,
  chromium,
  expect,
  type Frame,
  type Page,
  type Worker,
} from "@playwright/test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { full, problemA } from "../live/participant";
import { hasCleanSnapshot, readWebStorage } from "./secrets";
import { BANNER_BUTTON_OFFSET, solution, standTest } from "./stand";

const build = fileURLToPath(new URL("../../apps/extension/dist/e2e/chrome-mv3", import.meta.url));
const binary = process.env["BJ_CHROMIUM"];

const countPageScripts = async (background: Worker): Promise<number> =>
  await background.evaluate(async () => {
    type Extension = {
      readonly chrome: {
        readonly scripting: { getRegisteredContentScripts: () => Promise<readonly object[]> };
      };
    };
    const { scripting } = (globalThis as unknown as Extension).chrome;
    const scripts = await scripting.getRegisteredContentScripts();
    return scripts.length;
  });

type Fixtures = {
  readonly context: BrowserContext;
  readonly background: Worker;
  readonly extensionUrl: string;
};
type Options = {
  /** Starts the browser with these cookies blocked, as a user can do in its settings. */
  readonly blockedCookies: "all" | "none" | "third-party";
  /** Browser Accept-Language / UI locale used for first-run language detection. */
  readonly browserLocale: "en-US" | "ru-RU";
};

/** Calls a function with the window of the target: Chromium has no wrapped page object. */
export const inWindow = async <R>(target: Frame | Page, fn: (page: Window) => R): Promise<R> =>
  await target.evaluate(fn, await target.evaluateHandle<Window>("window"));

/** Everything an extension keeps outside the memory of its pages. */
const readWeb = async (page: Frame | Page) => await inWindow(page, readWebStorage);

export const expectNoSecrets = async (
  background: Worker,
  page: Frame | Page,
  tokens: readonly string[] = [],
): Promise<void> => {
  const extension = await background.evaluate(async () => {
    type ExtensionGlobal = {
      readonly chrome: {
        readonly storage: Record<"local" | "session", { get: (keys: null) => Promise<object> }>;
      };
    };
    const { storage } = (globalThis as unknown as ExtensionGlobal).chrome;
    return await Promise.all([storage.local.get(null), storage.session.get(null)]);
  });
  const top = await readWeb("page" in page ? page.page() : page);
  const frame = "page" in page ? await readWeb(page) : null;
  expect(hasCleanSnapshot({ extension, top, frame }, tokens)).toBe(true);
};

const blockCookies = async (profile: string, isEvery: boolean): Promise<void> => {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- A temporary directory created by the caller.
  await mkdir(path.join(profile, "Default"));
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- The same directory.
  await writeFile(
    path.join(profile, "Default", "Preferences"),
    JSON.stringify({
      profile: {
        block_third_party_cookies: true,
        cookie_controls_mode: 1,
        ...(isEvery && { default_content_setting_values: { cookies: 2 } }),
      },
    }),
  );
};

export const test = standTest.extend<Fixtures & Options>({
  blockedCookies: ["none", { option: true }],
  browserLocale: ["ru-RU", { option: true }],
  context: async ({ blockedCookies, browserLocale }, use) => {
    const profile = await mkdtemp(path.join(tmpdir(), "better-judge-"));
    if (blockedCookies !== "none") {
      await blockCookies(profile, blockedCookies === "all");
    }
    const context = await chromium.launchPersistentContext(profile, {
      locale: browserLocale,
      ...(binary === undefined ? { channel: "chromium" } : { executablePath: binary }),
      args: [
        `--disable-extensions-except=${build}`,
        `--load-extension=${build}`,
        // The popup is outside the emulated viewport, so its pictures need the scale of the browser.
        "--force-device-scale-factor=2",
      ],
      viewport: { width: 1440, height: 950 },
      deviceScaleFactor: 2,
    });
    await use(context);
    await context.close();
    await rm(profile, { recursive: true, force: true });
  },
  background: async ({ context }, use) => {
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
    // The extension works only on pages opened after its registration.
    await expect.poll(async () => await countPageScripts(worker)).toBe(1);
    const welcomeUrl = `${new URL("/", worker.url()).href}welcome.html`;
    for (const open of context.pages()) {
      if (open.url() === welcomeUrl) {
        await open.close();
      }
    }
    await use(worker);
  },
  extensionUrl: async ({ background }, use) => {
    await use(new URL("/", background.url()).href);
  },
});

const screenshots = process.env["BJ_SCREENSHOTS"];

/** Saves a picture for review when `BJ_SCREENSHOTS` names a directory. */
export const picture = async (page: Page, name: string): Promise<void> => {
  if (screenshots !== undefined) {
    await page.screenshot({ path: path.join(screenshots, `${name}.png`) });
  }
};

/** The banner has a closed shadow root, so the test clicks where its button is drawn. */
export const clickBanner = async (page: Page): Promise<void> => {
  const box = await page.locator("better-judge-banner").boundingBox();
  if (box === null) {
    throw new Error("Missing banner");
  }
  await page.mouse.click(box.x + BANNER_BUTTON_OFFSET, box.y + box.height / 2);
};

const appFrames = (page: Page): readonly Frame[] =>
  page.frames().filter((frame) => URL.parse(frame.url())?.pathname === "/app.html");

/** The frame with Better Judge. It is in a closed shadow root, so locators of the page miss it. */
export const openedApp = async (page: Page): Promise<Frame> => {
  await expect.poll(() => appFrames(page).length).toBe(1);
  const [app] = appFrames(page);
  if (app === undefined) {
    throw new Error("Better Judge has closed");
  }
  return app;
};

export const uploadSolution = async (app: Frame | Page): Promise<string> => {
  const marker = crypto.randomUUID();
  // Exercise upload with the language picker and Monaco ready.
  await expect(app.getByRole("heading", { name: problemA(full).name, exact: true })).toBeVisible();
  const language = app.getByRole("button", { name: /^Язык: /u });
  await expect(language).toBeVisible();
  await expect(app.locator(".monaco-editor .view-lines").first()).toBeVisible();
  await app.getByLabel("Загрузить файл").setInputFiles({
    name: "solution.py",
    mimeType: "text/plain",
    buffer: Buffer.from(solution(marker)),
  });
  await expect(language).toHaveAccessibleName(/Python/u);
  return marker;
};
