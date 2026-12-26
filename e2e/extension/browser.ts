import {
  type BrowserContext,
  chromium,
  expect,
  type Frame,
  type Page,
  type Worker,
} from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { manifest } from "../ejudge/stand-manifest";
import { full, problemA } from "../live/participant";
import { BANNER_BUTTON_OFFSET, solution, standTest } from "./stand";
import { hasStoredSession } from "./stored-secrets";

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

/** Everything an extension keeps outside the memory of its pages. */
const storedData = async (background: Worker, page: Frame | Page): Promise<string> => {
  const own = await background.evaluate(async () => {
    type ExtensionGlobal = {
      readonly chrome: {
        readonly storage: Record<"local" | "session", { get: (keys: null) => Promise<object> }>;
      };
    };
    const { storage } = (globalThis as unknown as ExtensionGlobal).chrome;
    return JSON.stringify(await Promise.all([storage.local.get(null), storage.session.get(null)]));
  });
  const web = JSON.stringify(
    await page.evaluate(() => [
      Object.entries(globalThis.localStorage),
      Object.entries(globalThis.sessionStorage),
    ]),
  );
  return `${own}${web}${page.url()}`;
};

export const expectNoSecrets = async (background: Worker, page: Frame | Page): Promise<void> => {
  const data = await storedData(background, page);
  expect(hasStoredSession(data)).toBe(false);
  expect(manifest.users.some((user) => data.includes(user.password))).toBe(false);
};

export const test = standTest.extend<Fixtures>({
  // eslint-disable-next-line no-empty-pattern -- Playwright requires a destructured first argument.
  context: async ({}, use) => {
    const profile = await mkdtemp(path.join(tmpdir(), "better-judge-"));
    const context = await chromium.launchPersistentContext(profile, {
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
