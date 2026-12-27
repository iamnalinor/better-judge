import { z } from "zod";

import type { Firefox } from "./browser";

const optionsTabs = new WeakMap<Firefox, string>();

/**
Firefox limits the APIs of app.html embedded in a site. Keep a top-level extension tab
for the lifetime of this test, so even an installed storage hook keeps its owning window.
Start in the app frame and return to the same judge tab, at the top level.
*/
export const runInExtension = async (firefox: Firefox, body: string, ...args: unknown[]) => {
  const { command, run } = firefox;
  const { value: judge } = z
    .object({ value: z.string() })
    .parse(await command("WebDriver:GetWindowHandle"));
  try {
    let handle = optionsTabs.get(firefox);
    if (handle === undefined) {
      const url = z.string().parse(await run('return browser.runtime.getURL("/options.html");'));
      const tab = await command("WebDriver:NewWindow", { type: "tab" });
      handle = z.object({ handle: z.string() }).parse(tab).handle;
      await command("WebDriver:SwitchToWindow", { handle });
      await firefox.open(url);
      optionsTabs.set(firefox, handle);
    } else {
      await command("WebDriver:SwitchToWindow", { handle });
    }
    return await run(body, ...args);
  } finally {
    await command("WebDriver:SwitchToWindow", { handle: judge });
  }
};
