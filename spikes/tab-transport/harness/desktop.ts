import { execFileSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";

/** Clicks with the mouse of the display. Only such a click makes the browser grant `activeTab`. */
export const clickScreen: (x: number, y: number) => Promise<void> = async (x, y) => {
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- The developer's system supplies xdotool.
  execFileSync("xdotool", [
    "mousemove",
    String(Math.round(x)),
    String(Math.round(y)),
    "sleep",
    "0.2",
    "click",
    "1",
  ]);
  await delay(100);
};

/** Repeats a check until it returns a value. */
export const waitFor: <T>(check: () => Promise<T | undefined>, what: string) => Promise<T> = async (
  check,
  what,
) => {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const value = await check();
    if (value !== undefined) {
      return value;
    }
    await delay(100);
  }
  throw new Error(`Timed out: ${what}`);
};
