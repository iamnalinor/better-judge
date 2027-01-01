import { expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { z } from "zod";

import type { Firefox } from "./browser";

const point = z.tuple([z.number(), z.number()]);
const PROMPT = "#addon-webext-permissions-notification";
const POPUP = "browser.webextension-popup-browser";

/** Observe until the target is stable. A missing target must never count as a click. */
const clickOnce = async (locate: () => Promise<unknown>): Promise<void> => {
  let previous: unknown;
  await expect
    .poll(async () => {
      const current = point.safeParse(await locate());
      const isStable = current.success && JSON.stringify(current.data) === JSON.stringify(previous);
      previous = current.data;
      return isStable;
    })
    .toBe(true);
  const [x, y] = point.parse(previous);
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- A tool of the developer's own system, see docs/extension.md.
  execFileSync("xdotool", ["mousemove", String(x), String(y), "sleep", "0.2", "click", "1"]);
};

const locate = async (firefox: Firefox, selector: string, offset?: [number, number]) =>
  await firefox.runInChrome(
    `const target = document.querySelector(args[0]);
     if (!target || target.disabled || target.getAttribute("aria-disabled") === "true") return null;
     const box = target.getBoundingClientRect();
     const [x, y] = args[1] ?? [box.width / 2, box.height / 2];
     if (x <= 0 || y <= 0 || x >= box.width || y >= box.height) return null;
     return [Math.round((mozInnerScreenX + box.x + x) * devicePixelRatio),
             Math.round((mozInnerScreenY + box.y + y) * devicePixelRatio)];`,
    selector,
    offset ?? null,
  );

export const clickBrowser = async (firefox: Firefox, selector: string): Promise<void> => {
  await clickOnce(async () => await locate(firefox, selector));
};

export const clickPopup = async (firefox: Firefox, label: string): Promise<void> => {
  await clickOnce(async () => {
    const offset = point.safeParse(
      await firefox.run(
        `const popup = browser.extension.getViews({ type: "popup" })[0];
       const button = [...(popup?.document.querySelectorAll("button") ?? [])].find(
         (b) => !b.disabled && b.textContent.trim() === args[0]);
       const box = button?.getBoundingClientRect();
       return box?.width && box.height ? [box.x + box.width / 2, box.y + box.height / 2] : null;`,
        label,
      ),
    );
    return offset.success ? await locate(firefox, POPUP, offset.data) : null;
  });
};

/** A trusted click can still be rejected if Firefox repositions the panel after our last check. */
const clickPermission = async (firefox: Firefox, selector: string) => {
  await clickOnce(async () => {
    const ready = await firefox.runInChrome(
      `const panel = document.querySelector(args[0]);
       const shown = panel?.notification?.timeShown;
       const delay = Services.prefs.getIntPref("security.notification_enable_delay",
         Services.prefs.getIntPref("security.dialog_enable_delay", 1000));
       return document.hasFocus() && !panel?.matches(":-moz-window-inactive") &&
         shown != null && ChromeUtils.now() - shown >= delay;`,
      PROMPT,
    );
    return ready === true ? await locate(firefox, selector) : null;
  });
};

export const answerPrompt = async (
  firefox: Firefox,
  button: "primary" | "secondary",
): Promise<void> => {
  const selector = `${PROMPT} .popup-notification-${button}-button`;
  await expect
    .poll(async () => point.safeParse(await locate(firefox, selector)).success)
    .toBe(true);
  await firefox.runInChrome(
    `const root = document.documentElement;
     root.removeAttribute("data-permission-click");
     document.querySelector(args[0]).addEventListener("click", (event) => {
       if (event.isTrusted && !event.currentTarget.disabled) root.setAttribute("data-permission-click", args[0]);
     }, { capture: true, once: true });`,
    selector,
  );
  await clickPermission(firefox, selector);
  await expect
    .poll(
      async () =>
        await firefox.runInChrome(
          'return document.documentElement.getAttribute("data-permission-click") === args[0];',
          selector,
        ),
    )
    .toBe(true);
  // Only a click rejected by Firefox's security delay extends this timestamp.
  const rejected = await firefox.runInChrome(
    `const n = document.querySelector(args[0])?.notification;
     return PopupNotifications.isPanelOpen && n && n.timeShown > n.timeShownWithoutClickExtensions;`,
    PROMPT,
  );
  if (rejected === true) {
    await clickPermission(firefox, selector);
  }
  await expect
    .poll(
      async () =>
        await firefox.runInChrome(
          "return !PopupNotifications.isPanelOpen || !document.querySelector(args[0])?.notification;",
          PROMPT,
        ),
    )
    .toBe(true);
};

export const answerReturn = async (
  firefox: Firefox,
  question: string,
  answer: "accept" | "cancel",
) => {
  await expect
    .poll(
      async () =>
        await firefox.runInChrome(
          `const prompt = window.returnPrompt;
     if (!prompt || prompt.dialog.closed) return false;
     const { args: details, Dialog } = prompt.dialog;
     const button = Dialog.ui[args[1] === "accept" ? "button0" : "button1"];
     return prompt.fromPopup && details.promptType === "confirm" && details.text === args[0] &&
       !button.disabled && button.getBoundingClientRect().width > 0;`,
          question,
          answer,
        ),
    )
    .toBe(true);
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- Drive Firefox's native dialog on the test display.
  execFileSync("xdotool", ["key", answer === "accept" ? "Return" : "Escape"]);
  await expect
    .poll(async () => await firefox.runInChrome("return window.returnPrompt.dialog.closed;"))
    .toBe(true);
};
