import { expect } from "@playwright/test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

import { alice } from "../../ejudge/stand-manifest";
import { full, problemA } from "../../live/participant";
import { BANNER_BUTTON_OFFSET, solution, standTest } from "../stand";
import { type Command, freePort, startFirefox } from "./marionette";
import { observeJudge } from "../proxy";

const build = fileURLToPath(
  new URL("../../../apps/extension/dist/e2e/firefox-mv3", import.meta.url),
);
const EXTENSION_ID = "better-judge@iamnalinor.github.io";
const value = z.object({ value: z.unknown() });
const scriptResult = z.union([z.object({ error: z.string() }), z.object({ result: z.unknown() })]);
const ELEMENT = "element-6066-11e4-a52e-4f735466cecf";
const element = z.object({ [ELEMENT]: z.string() });
const FIND =
  "return [...document.querySelectorAll(args[0])].find((e) => e.textContent.trim().startsWith(args[1]))";
const SHADOW = "shadow-6066-11e4-a52e-4f735466cecf";
const shadow = z.object({ [SHADOW]: z.string() });

/**
Mozilla turns Happy Eyeballs on for release users through a remote rollout. With it Firefox repeats
a dropped POST, so the tests always set it. See packages/transport-ext/src/connection-rule.ts.
*/
const preferences = (port: number, isStrict: boolean): string =>
  Object.entries({
    ...(isStrict && { "browser.contentblocking.category": "strict" }),
    "marionette.port": port,
    "remote.prefs.recommended": false,
    "network.http.happy_eyeballs_enabled": true,
    // Windows of the first run and of the updater would cover the popup.
    "app.update.disabledForTesting": true,
    "browser.aboutwelcome.enabled": false,
    "browser.preonboarding.enabled": false,
    "browser.startup.homepage_override.mstone": "ignore",
    "datareporting.policy.dataSubmissionPolicyBypassNotification": true,
    "termsofuse.bypassNotification": true,
  })
    .map(([name, setting]) => `user_pref(${JSON.stringify(name)}, ${JSON.stringify(setting)});\n`)
    .join("");

const createFirefox = (command: Command) => {
  /** Runs a function body in the page of the first tab. Its arguments are in `args`. */
  const run = async (body: string, ...args: readonly unknown[]): Promise<unknown> => {
    const reply = await command("WebDriver:ExecuteAsyncScript", {
      script: `const done = arguments[arguments.length - 1];
        (async (...args) => { ${body} })(...arguments).then((result) => done({result:result ?? null}), (error) => done({error:String(error)}));`,
      args,
    });
    const answer = scriptResult.parse(value.parse(reply).value);
    if ("error" in answer) {
      throw new Error(answer.error);
    }
    return answer.result;
  };
  /** Runs a function body in the browser's own window, with its privileges. */
  const runInChrome = async (body: string, ...args: readonly unknown[]): Promise<unknown> => {
    await command("Marionette:SetContext", { value: "chrome" });
    try {
      return await run(body, ...args);
    } finally {
      await command("Marionette:SetContext", { value: "content" });
    }
  };
  const find = async (selector: string, text = ""): Promise<string> => {
    const found = await run(`${FIND};`, selector, text);
    return element.parse(found)[ELEMENT];
  };
  const moveHistory = async (step: "goBack" | "goForward"): Promise<void> => {
    await runInChrome("gBrowser.selectedBrowser[args[0]]();", step);
  };
  return {
    command,
    run,
    /** Goes on inside a frame: of the page itself or of the closed shadow root of `host`. */
    enterFrame: async (host?: string) => {
      const target = { using: "css selector", value: "iframe" };
      let reply: unknown;
      if (host === undefined) {
        reply = await command("WebDriver:FindElement", target);
      } else {
        const root = await command("WebDriver:GetShadowRoot", { id: await find(host) });
        const shadowRoot = shadow.parse(value.parse(root).value)[SHADOW];
        reply = await command("WebDriver:FindElementFromShadowRoot", { ...target, shadowRoot });
      }
      const frame = element.parse(value.parse(reply).value)[ELEMENT];
      await command("WebDriver:SwitchToFrame", { element: frame });
    },
    leaveFrame: async () => {
      await command("WebDriver:SwitchToFrame", { id: null });
    },
    goBack: async () => {
      await moveHistory("goBack");
    },
    goForward: async () => {
      await moveHistory("goForward");
    },
    runInChrome,
    inSandbox: async (script: string) => {
      const frame = await find('iframe[src$="/bj/runner/sandbox.html"]');
      await command("WebDriver:SwitchToFrame", { element: frame });
      try {
        return await run(script);
      } finally {
        await command("WebDriver:SwitchToParentFrame");
      }
    },
    open: async (url: string) => {
      await command("WebDriver:Navigate", { url });
    },
    click: async (selector: string, text = "") => {
      await expect.poll(async () => await run(`${FIND} !== undefined;`, selector, text)).toBe(true);
      await command("WebDriver:ElementClick", { id: await find(selector, text) });
    },
    type: async (selector: string, text: string) => {
      await command("WebDriver:ElementSendKeys", { id: await find(selector), text });
    },
    text: async () => String(await run("return document.body.innerText")),
  };
};

export type Firefox = ReturnType<typeof createFirefox>;

type Fixtures = {
  readonly firefox: Firefox;
  readonly observedJudge: Awaited<ReturnType<typeof observeJudge>>;
  readonly extensionUrl: string;
};
type Options = {
  /** Turns the strict protection against tracking on, as a user can do in the settings. */
  readonly isStrict: boolean;
};

const extensionRoot = async (firefox: Firefox): Promise<string> => {
  const host = await firefox.runInChrome(
    "return WebExtensionPolicy.getByID(args[0]).mozExtensionHostname;",
    EXTENSION_ID,
  );
  return `moz-extension://${z.string().parse(host)}/`;
};

export const test = standTest.extend<Fixtures & Options>({
  observedJudge: async ({ judge }, use) => {
    const proxy = await observeJudge(judge);
    try {
      await use(proxy);
    } finally {
      proxy.close();
    }
  },
  isStrict: [false, { option: true }],
  firefox: async ({ isStrict }, use) => {
    const profile = await mkdtemp(path.join(tmpdir(), "better-judge-firefox-"));
    const port = await freePort();
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- A temporary directory created above.
    await writeFile(path.join(profile, "user.js"), preferences(port, isStrict));
    const { close, command } = await startFirefox(
      process.env["BJ_FIREFOX"] ?? "firefox",
      profile,
      port,
    );
    try {
      await command("WebDriver:SetWindowRect", { width: 1500, height: 1050 });
      await command("Addon:Install", { path: build, temporary: true });
      await use(createFirefox(command));
    } finally {
      await close();
      await rm(profile, { recursive: true, force: true, maxRetries: 5 });
    }
  },
  extensionUrl: async ({ firefox }, use) => {
    await use(await extensionRoot(firefox));
  },
});

/** Opens the page of the judge and presses the banner there. */
export const clickBanner = async (
  firefox: Firefox,
  judge: string,
  prepare?: () => Promise<void>,
): Promise<void> => {
  const { protocol, hostname } = new URL(judge);
  await firefox.open(`${await extensionRoot(firefox)}options.html`);
  await expect
    .poll(
      async () =>
        await firefox.run(
          `return (await browser.scripting.getRegisteredContentScripts()).some(s =>
      s.id === "better-judge-page" && s.runAt === "document_start" && s.matches.includes(args[0]));`,
          `${protocol}//${hostname}/*`,
        ),
    )
    .toBe(true);
  await firefox.open(`${judge}/cgi-bin/new-client?contest_id=${full.id}`);
  await expect
    .poll(
      async () =>
        await firefox.run("return document.querySelector('better-judge-banner') !== null;"),
    )
    .toBe(true);
  await prepare?.();
  // The shadow root is closed, so the test clicks where the button is drawn.
  const [x, y] = (await firefox.run(
    `const box = document.querySelector("better-judge-banner").getBoundingClientRect();
     return [Math.round(box.x + args[0]), Math.round(box.y + box.height / 2)];`,
    BANNER_BUTTON_OFFSET,
  )) as [number, number];
  await firefox.command("WebDriver:PerformActions", {
    actions: [
      {
        type: "pointer",
        id: "mouse",
        parameters: { pointerType: "mouse" },
        actions: [
          { type: "pointerMove", x, y },
          { type: "pointerDown", button: 0 },
          { type: "pointerUp", button: 0 },
        ],
      },
    ],
  });
};

/** Goes on inside Better Judge, which replaces the page of the judge. */
export const openedApp = async (firefox: Firefox, timeout = 15_000): Promise<void> => {
  await firefox.leaveFrame();
  await expect
    .poll(
      async () => await firefox.run("return document.querySelector('better-judge-app') !== null;"),
      { timeout },
    )
    .toBe(true);
  await firefox.enterFrame("better-judge-app");
  await expect.poll(firefox.text).not.toBe("");
};

export const appUrl = (extensionUrl: string, origin: string): string => {
  const server = encodeURIComponent(`${origin}/cgi-bin/new-client`);
  return `${extensionUrl}app.html?server=${server}&contest=${full.id}`;
};

/** Signs in on the open app page. */
export const signIn = async (firefox: Firefox, { login, password } = alice): Promise<void> => {
  await firefox.click('input[type="password"]');
  await firefox.type('input:not([type="password"])', login);
  await firefox.type('input[type="password"]', password);
  await firefox.click("button", "Войти");
};

/** Signs in on the open app page and opens the first problem. */
export const enterProblem = async (firefox: Firefox): Promise<void> => {
  await signIn(firefox);
  const { name, shortName } = problemA(full);
  await expect.poll(firefox.text).toContain(name);
  await firefox.click("button", `${shortName}${name}`);
  // Exercise upload with the language picker and Monaco ready.
  await expect
    .poll(
      async () =>
        await firefox.run(
          `return document.querySelector("h1")?.textContent.includes(args[0]) === true
             && document.querySelector('[aria-label^="Язык: "]') !== null
             && document.querySelector(".monaco-editor .view-lines") !== null;`,
          name,
        ),
    )
    .toBe(true);
};

export const uploadSolution = async (firefox: Firefox): Promise<string> => {
  const marker = crypto.randomUUID();
  // The content process may not read files from the disk, so the page makes the file itself.
  await firefox.run(
    `const files = new DataTransfer();
     files.items.add(new File([args[0]], "solution.py", { type: "text/plain" }));
     const input = document.querySelector('input[type="file"]');
     input.files = files.files;
     input.dispatchEvent(new Event("change", { bubbles: true }));`,
    solution(marker),
  );
  await expect
    .poll(
      async () =>
        await firefox.run(
          "return document.querySelector('[aria-label^=\"Язык: \"]')?.getAttribute('aria-label');",
        ),
    )
    .toContain("Python");
  return marker;
};

/** Submits the solution and waits until its own run, not an earlier one, gets the verdict. */
export const submitAndWait = async (firefox: Firefox, marker: string): Promise<void> => {
  await firefox.click("button", "Отправить");
  await expect
    .poll(
      async () =>
        await firefox.run(
          `const panel = [...document.querySelectorAll("[role=tabpanel]")]
             .find((e) => e.innerText.includes("Страница посылки"));
           return panel?.innerText.includes(args[0])
             ? (panel.querySelector(".bj-vtext-head")?.dataset.v ?? "none") : "no run";`,
          marker,
        ),
      { timeout: 45_000 },
    )
    .toBe("OK");
};
