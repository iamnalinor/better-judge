import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { clickScreen, waitFor } from "./desktop.ts";

type Target = { targetId: string; type: string; url: string };
type Send = (method: string, params?: object, sessionId?: string) => Promise<unknown>;

const WINDOW = { width: 1300, height: 900 };
// The place of the pinned icon in a window of this size.
const ICON = { x: 1146, y: 63 };
const FIRST_TAB = { x: 150, y: 20 };

/** Chromium derives the id of an unpacked extension from its path. */
const extensionId: (directory: string) => string = (directory) =>
  Array.from(createHash("sha256").update(directory).digest("hex").slice(0, 32), (digit) =>
    String.fromCodePoint(97 + Number.parseInt(digit, 16)),
  ).join("");

const connect: (profile: string) => Promise<Send> = async (profile) => {
  const address = await waitFor(async () => {
    try {
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- A temporary directory of this run.
      const file = await readFile(path.join(profile, "DevToolsActivePort"), "utf8");
      const [port, route] = file.split("\n", 2);
      return route === undefined ? undefined : `ws://127.0.0.1:${port}${route}`;
    } catch {
      return;
    }
  }, "DevTools of Chromium");
  const socket = new WebSocket(address);
  await once(socket, "open");
  const pending = new Map<number, PromiseWithResolvers<unknown>>();
  let lastId = 0;
  socket.addEventListener("message", ({ data }) => {
    const {
      id = 0,
      error,
      result,
    } = JSON.parse(String(data)) as { id?: number; error?: { message: string }; result?: unknown };
    const waiting = pending.get(id);
    if (error === undefined) {
      waiting?.resolve(result);
    } else {
      waiting?.reject(new Error(error.message));
    }
    pending.delete(id);
  });
  return async (method, params = {}, sessionId?) => {
    lastId += 1;
    const reply: PromiseWithResolvers<unknown> = Promise.withResolvers();
    pending.set(lastId, reply);
    socket.send(JSON.stringify({ id: lastId, method, params, sessionId }));
    return await reply.promise;
  };
};

const launch: (binary: string, extension: string, profile: string) => Promise<void> = async (
  binary,
  extension,
  profile,
) => {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- A temporary directory of this run.
  await mkdir(path.join(profile, "Default"), { recursive: true });
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- A temporary directory of this run.
  await writeFile(
    path.join(profile, "Default", "Preferences"),
    JSON.stringify({
      extensions: { pinned_extensions: [extensionId(extension)] },
      // The offer to sign in moves the icon.
      signin: { allowed: false, allowed_on_next_startup: false },
    }),
  );
  const browser = spawn(
    binary,
    [
      "--no-sandbox",
      "--no-first-run",
      "--no-default-browser-check",
      "--no-proxy-server",
      "--password-store=basic",
      "--disable-background-networking",
      "--disable-component-update",
      "--disable-features=HttpsUpgrades,HttpsFirstBalancedModeAutoEnable",
      "--host-resolver-rules=MAP *.test 127.0.0.1",
      "--remote-debugging-port=0",
      "--window-position=0,0",
      `--window-size=${WINDOW.width},${WINDOW.height}`,
      `--user-data-dir=${profile}`,
      `--disable-extensions-except=${extension}`,
      `--load-extension=${extension}`,
      "about:blank",
    ],
    { stdio: "ignore" },
  );
  browser.unref();
};

const createTargets: (send: Send) => SpikeTargets = (send) => {
  const find: (isWanted: (target: Target) => boolean) => Promise<Target | undefined> = async (
    isWanted,
  ) => {
    const { targetInfos } = (await send("Target.getTargets")) as { targetInfos: Target[] };
    return targetInfos.find((target) => isWanted(target));
  };
  /** The harness attaches for one command only: an attached debugger changes how tabs live. */
  const command: SpikeCommand = async (targetId, method, params = {}) => {
    const { sessionId } = (await send("Target.attachToTarget", { targetId, flatten: true })) as {
      sessionId: string;
    };
    try {
      if (method.startsWith("ServiceWorker.")) {
        await send("ServiceWorker.enable", {}, sessionId);
      }
      return await send(method, params, sessionId);
    } finally {
      await send("Target.detachFromTarget", { sessionId });
    }
  };
  const evaluate: SpikeTargets["evaluate"] = async (targetId, body) => {
    const { result, exceptionDetails } = (await command(targetId, "Runtime.evaluate", {
      expression: `(async () => { ${body} })()`,
      awaitPromise: true,
      returnByValue: true,
    })) as { result: { value?: unknown }; exceptionDetails?: { text: string } };
    if (exceptionDetails !== undefined) {
      throw new Error(`The page threw an error: ${exceptionDetails.text}`);
    }
    return result.value;
  };
  return { find, command, evaluate };
};

const createNavigation: (
  targets: SpikeTargets,
  findJudge: () => Promise<string>,
) => Pick<SpikeBrowser, "back" | "open" | "reload"> = ({ command, evaluate }, findJudge) => {
  const navigate: (action: () => Promise<unknown>) => Promise<void> = async (action) => {
    await evaluate(await findJudge(), "globalThis.spikeOldPage = true;");
    await action();
    await waitFor(async () => {
      try {
        const loaded = await evaluate(
          await findJudge(),
          "return globalThis.spikeOldPage !== true && document.readyState === 'complete';",
        );
        return loaded === true ? true : undefined;
      } catch {
        // The page went away during the call.
        return;
      }
    }, "navigation");
  };
  return {
    open: async (url) => {
      await navigate(async () => await command(await findJudge(), "Page.navigate", { url }));
    },
    reload: async () => {
      await navigate(async () => await command(await findJudge(), "Page.reload"));
    },
    back: async () => {
      // The page may come back from the cache together with its old variables.
      await evaluate(await findJudge(), "setTimeout(() => history.back(), 0);");
      await delay(1000);
    },
  };
};

const isJudge = ({ type, url }: Target): boolean =>
  type === "page" && !url.startsWith("chrome-extension:") && !url.includes("tab=second");

const showJudge = async (): Promise<void> => {
  await clickScreen(FIRST_TAB.x, FIRST_TAB.y);
  await delay(300);
};

export const startChromium: SpikeStart = async ({ binary, extension, profile }) => {
  await launch(binary, extension, profile);
  const send = await connect(profile);
  const targets = createTargets(send);
  const { find, command, evaluate } = targets;
  // A discarded tab gets a new target, so its id is looked up every time.
  const findJudge = async () => {
    const { targetId } = await waitFor(async () => await find(isJudge), "the judge tab");
    return targetId;
  };
  await findJudge();
  const findApp = async () =>
    await find(({ type, url }) => type === "page" && url.includes("/app.html"));
  const app: SpikeBrowser["app"] = async (method, ...args) => {
    const target = await waitFor(findApp, "the application page");
    return await evaluate(
      target.targetId,
      `return await globalThis.spike[${JSON.stringify(method)}](...${JSON.stringify(args)});`,
    );
  };
  return {
    ...createNavigation(targets, findJudge),
    app,
    showJudge,
    page: async (body) => await evaluate(await findJudge(), body),
    closeJudge: async () => {
      await send("Target.closeTarget", { targetId: await findJudge() });
    },
    click: async () => {
      const before = (await findApp()) === undefined ? 0 : Number(await app("attachments"));
      await showJudge();
      await clickScreen(ICON.x, ICON.y);
      await waitFor(async () => {
        const isAttached =
          (await findApp()) !== undefined && Number(await app("attachments")) > before;
        return isAttached ? true : undefined;
      }, "the click on the icon");
    },
    stopBackground: async () => {
      const { targetId } = await waitFor(findApp, "the application page");
      await command(targetId, "ServiceWorker.stopAllWorkers");
    },
    setFrozen: async (isFrozen) => {
      await command(await findJudge(), "Page.setWebLifecycleState", {
        state: isFrozen ? "frozen" : "active",
      });
    },
    close: async () => {
      await send("Browser.close");
      await delay(500);
    },
  };
};
