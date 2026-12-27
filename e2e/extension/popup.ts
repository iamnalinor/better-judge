import { type BrowserContext, expect, type Page, type Worker } from "@playwright/test";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";

const reply = z.object({ id: z.literal(1), result: z.record(z.string(), z.unknown()) });
const evaluated = z.object({ result: z.object({ value: z.string().optional() }) });
const captured = z.object({ data: z.string() });

export type Popup = {
  readonly settings: () => Promise<void>;
  readonly click: () => Promise<void>;
  readonly toggle: () => Promise<void>;
  readonly text: () => Promise<string>;
  readonly picture: (name: string) => Promise<void>;
};

const popupTarget = async (context: BrowserContext, page: Page): Promise<string | undefined> => {
  const session = await context.newCDPSession(page);
  const { targetInfos } = await session.send("Target.getTargets");
  await session.detach();
  return targetInfos.find(({ url }) => url.endsWith("/popup.html"))?.targetId;
};

/** Sends one DevTools command to the popup. */
const createSend = (context: BrowserContext, page: Page, targetId: string) => {
  return async (method: string, params: object): Promise<unknown> => {
    const session = await context.newCDPSession(page);
    const { sessionId } = await session.send("Target.attachToTarget", { targetId });
    const answer = new Promise<string>((resolve) => {
      session.once("Target.receivedMessageFromTarget", ({ message }) => {
        resolve(message);
      });
    });
    await session.send("Target.sendMessageToTarget", {
      message: JSON.stringify({ id: 1, method, params }),
      sessionId,
    });
    const { result } = reply.parse(JSON.parse(await answer));
    await session.detach();
    return result;
  };
};

/**
Opens the real popup over the active tab. Playwright does not report popups as pages, so it is
driven through DevTools.
*/
export const openPopup = async (
  context: BrowserContext,
  background: Worker,
  page: Page,
): Promise<Popup> => {
  await page.bringToFront();
  await background.evaluate(async () => {
    type Extension = { readonly chrome: { readonly action: { openPopup: () => Promise<void> } } };
    await (globalThis as unknown as Extension).chrome.action.openPopup();
  });
  const targetId = await popupTarget(context, page);
  if (targetId === undefined) {
    throw new Error("The popup did not open");
  }
  const send = createSend(context, page, targetId);
  const evaluate = async (expression: string) =>
    evaluated.parse(await send("Runtime.evaluate", { expression })).result.value ?? "";
  return {
    settings: async () => {
      await evaluate(`document.querySelector('[aria-label="Настройки"]').click()`);
    },
    click: async () => {
      // The first button opens the settings, the main one is at the bottom.
      await evaluate("[...document.querySelectorAll('button')].at(-1).click()");
    },
    toggle: async () => {
      await evaluate("document.querySelector('input[type=checkbox]').click()");
    },
    text: async () => await evaluate("document.body.innerText"),
    picture: async (name) => {
      const directory = process.env["BJ_SCREENSHOTS"];
      if (directory === undefined) {
        return;
      }
      const { data } = captured.parse(await send("Page.captureScreenshot", {}));
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- The person running the suite names the directory.
      await writeFile(path.join(directory, `${name}.png`), data, "base64");
    },
  };
};

/** Brings back the page under Better Judge. */
export const returnToSite = async (
  context: BrowserContext,
  background: Worker,
  page: Page,
): Promise<void> => {
  const popup = await openPopup(context, background, page);
  await expect.poll(popup.text).toContain("Вернуться на оригинальный eJudge");
  await popup.click();
};
