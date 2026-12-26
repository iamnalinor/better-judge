import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, writeFile } from "node:fs/promises";
import { type AddressInfo, createServer } from "node:net";
import path from "node:path";
import process from "node:process";
import { setTimeout as delay } from "node:timers/promises";

import { clickScreen, waitFor } from "./desktop.ts";
import { connectMarionette } from "./marionette.ts";

const EXTENSION_ID = "tab-transport@spike.invalid";
const WIDGET = "tab-transport_spike_invalid";

const freePort = async () => {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  server.close();
  return port;
};

const preferences: (port: number) => string = (port) =>
  Object.entries({
    "marionette.port": port,
    "remote.prefs.recommended": false,
    // Mozilla turns it on for release users through a remote rollout, and it adds repeated POSTs.
    "network.http.happy_eyeballs_enabled": true,
    "network.dns.localDomains": "judge.test,other.test",
    "network.proxy.type": 0,
    "dom.security.https_first": false,
    "app.update.disabledForTesting": true,
    "browser.aboutwelcome.enabled": false,
    "browser.preonboarding.enabled": false,
    "browser.startup.homepage_override.mstone": "ignore",
    "datareporting.policy.dataSubmissionPolicyBypassNotification": true,
    "termsofuse.bypassNotification": true,
    "signon.rememberSignons": false,
  })
    .map(([name, value]) => `user_pref(${JSON.stringify(name)}, ${JSON.stringify(value)});\n`)
    .join("");

type Command = (name: string, parameters?: object) => Promise<unknown>;
type Run = (body: string, ...args: readonly unknown[]) => Promise<unknown>;

const launch: (options: Parameters<SpikeStart>[0]) => Promise<Command> = async ({
  binary,
  extension,
  profile,
}) => {
  const port = await freePort();
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- A temporary directory of this run.
  await mkdir(profile, { recursive: true });
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- A temporary directory of this run.
  await writeFile(path.join(profile, "user.js"), preferences(port));
  const browser = spawn(
    binary,
    ["--remote-allow-system-access", "--marionette", "--profile", profile],
    {
      stdio: "ignore",
      env: { ...process.env, HOME: profile, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: "1" },
    },
  );
  browser.unref();
  const command = await connectMarionette(port);
  await command("WebDriver:NewSession");
  await command("WebDriver:SetWindowRect", { x: 0, y: 0, width: 1300, height: 900 });
  await command("Addon:Install", { path: extension, temporary: true });
  return command;
};

const createRun: (command: Command) => { run: Run; runInChrome: Run } = (command) => {
  const run: Run = async (body, ...args) => {
    const { value } = (await command("WebDriver:ExecuteAsyncScript", {
      script: `const done = arguments[arguments.length - 1];
          (async (...args) => { ${body} })(...arguments)
            .then((value) => done({ value }), (error) => done({ error: String(error) }));`,
      args,
    })) as { value: unknown };
    const { value: result, error } = value as { value?: unknown; error?: string };
    if (error !== undefined) {
      throw new Error(error);
    }
    return result;
  };
  return {
    run,
    /** Runs a function body in the browser's own window, with its privileges. */
    runInChrome: async (body, ...args) => {
      await command("Marionette:SetContext", { value: "chrome" });
      try {
        return await run(body, ...args);
      } finally {
        await command("Marionette:SetContext", { value: "content" });
      }
    },
  };
};

const createApp: (
  command: Command,
  run: Run,
) => Pick<SpikeBrowser, "app"> & { findApp: () => Promise<string | undefined> } = (
  command,
  run,
) => {
  const known: { app: string | undefined } = { app: undefined };
  const findApp = async () => {
    const handles = (await command("WebDriver:GetWindowHandles")) as string[];
    const unknown = known.app === undefined ? handles : [];
    for (const handle of unknown) {
      await command("WebDriver:SwitchToWindow", { handle, focus: false });
      const { value } = (await command("WebDriver:GetCurrentURL")) as { value: string };
      if (value.includes("/app.html")) {
        known.app = handle;
      }
    }
    return known.app;
  };
  return {
    findApp,
    app: async (method, ...args) => {
      const handle = await waitFor(findApp, "the application page");
      await command("WebDriver:SwitchToWindow", { handle, focus: false });
      // The arguments and the result cross two compartments as JSON.
      const text = await run(
        `const page = window.wrappedJSObject ?? window;
         const parameters = page.JSON.parse(args[1]);
         return JSON.stringify(await page.spike[args[0]](...parameters)) ?? "null";`,
        method,
        JSON.stringify(args),
      );
      return JSON.parse(String(text)) as unknown;
    },
  };
};

/** What the harness does with the window of the browser rather than with a page. */
const createWindow = (runInChrome: Run) => ({
  prepare: async () => {
    await runInChrome(
      `CustomizableUI.addWidgetToArea(args[0] + "-browser-action", "nav-bar");
       gBrowser.selectedTab.id = "judge-tab";`,
      WIDGET,
    );
  },
  /** Marionette marks every tab it visits as visible. This returns the hidden ones to normal. */
  hideInactiveTabs: async () => {
    await runInChrome(
      `for (const tab of gBrowser.tabs) {
         if (!tab.selected && tab.linkedPanel) tab.linkedBrowser.docShellIsActive = false;
       }`,
    );
  },
  showJudge: async () => {
    await runInChrome("gBrowser.selectedTab = document.getElementById('judge-tab');");
    await delay(300);
  },
  closeJudge: async () => {
    await runInChrome("gBrowser.removeTab(document.getElementById('judge-tab'));");
  },
  clickIcon: async () => {
    const [x, y] = (await runInChrome(
      `const box = document.getElementById(args[0] + "-BAP").getBoundingClientRect();
       return [mozInnerScreenX + box.x + box.width / 2, mozInnerScreenY + box.y + box.height / 2]
         .map((value) => value * devicePixelRatio);`,
      WIDGET,
    )) as [number, number];
    await clickScreen(x, y);
  },
  stopBackground: async () => {
    await runInChrome(
      "await WebExtensionPolicy.getByID(args[0]).extension.terminateBackground();",
      EXTENSION_ID,
    );
  },
});

export const startFirefox: SpikeStart = async (options) => {
  const command = await launch(options);
  const { run, runInChrome } = createRun(command);
  const { app, findApp } = createApp(command, run);
  const { prepare, hideInactiveTabs, clickIcon, ...window } = createWindow(runInChrome);
  const [judge] = (await command("WebDriver:GetWindowHandles")) as string[];
  await prepare();

  const inJudge = async <T>(work: () => Promise<T>): Promise<T> => {
    await command("WebDriver:SwitchToWindow", { handle: judge, focus: false });
    const result = await work();
    await hideInactiveTabs();
    return result;
  };
  return {
    ...window,
    app,
    open: async (url) => {
      await inJudge(async () => await command("WebDriver:Navigate", { url }));
    },
    reload: async () => {
      await inJudge(async () => await command("WebDriver:Refresh"));
    },
    back: async () => {
      await inJudge(async () => await command("WebDriver:Back"));
    },
    page: async (body) => await inJudge(async () => await run(body)),
    click: async () => {
      const before = (await findApp()) === undefined ? 0 : Number(await app("attachments"));
      await window.showJudge();
      await clickIcon();
      await waitFor(async () => {
        const isAttached =
          (await findApp()) !== undefined && Number(await app("attachments")) > before;
        return isAttached ? true : undefined;
      }, "the click on the icon");
      await hideInactiveTabs();
    },
    close: async () => {
      await command("Marionette:Quit", { flags: ["eForceQuit"] });
      await delay(300);
    },
  };
};
