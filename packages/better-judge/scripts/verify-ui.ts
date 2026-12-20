import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { type BrowserType, chromium, type Page, webkit } from "playwright";
import { preview } from "vite";
import { z } from "zod";

import { packageManifest } from "./package-manifest.ts";

const hasMonaco = Object.hasOwn(packageManifest.exports, "./ui/monaco-preload");
const preload = `import { preloadMonaco } from "@iamnalinor/better-judge/ui/monaco-preload";
document.body.addEventListener("preload-monaco", preloadMonaco);
`;

/* eslint-disable unicorn/no-incorrect-template-string-interpolation -- Braces in this fixture are literal JSX. */
const client = `import { Button, ContestAppProvider, createContestApp, Tex, VerdictChip, type RouterAdapter } from "@iamnalinor/better-judge/ui";
import { createContestRoutes, reactRouterAdapter, type CreateContestRoutesOptions } from "@iamnalinor/better-judge/ui/react-router";
import { QueryClient, useQueryClient } from "@tanstack/react-query";
import { createRoot } from "react-dom/client";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router";

const client = new QueryClient();
const adapter: RouterAdapter = reactRouterAdapter("/judge/");
const Link = adapter.Link;
const unexpected = () => { throw new Error("Unexpected provider operation"); };
const app = createContestApp({
  instance: { origin: location.origin, entryPath: "/" },
  queryClient: client,
  provider: {
    kind: "smoke",
    catalog: async () => ({ load: async () => [] }),
    probe: unexpected,
    contestInfo: unexpected,
    login: unexpected,
  },
});

function Layout() {
  const { pathname } = adapter.useLocation();
  const activeClient = useQueryClient();
  if (activeClient !== client || adapter.basePath !== "/judge") {
    throw new Error("The host contexts were not shared.");
  }
  return <section>
    <Button variant="primary">Run</Button>
    <VerdictChip tone="OK">OK</VerdictChip>
    <Tex>{"$$x^2$$"}</Tex>
    <Link to="/judge/login?contestId=1">Login</Link>
    <output>{pathname}</output>
    <Outlet />
  </section>;
}

const options: CreateContestRoutesOptions = { basePath: "/judge/", layout: Layout };
const router = createMemoryRouter(createContestRoutes(options), { initialEntries: ["/judge"] });
const root = document.querySelector("#root");
if (!root) throw new Error("Missing root");
createRoot(root).render(
  <ContestAppProvider app={app} router={adapter}>
    <RouterProvider router={router} />
  </ContestAppProvider>,
);
`;
/* eslint-enable unicorn/no-incorrect-template-string-interpolation -- End of the literal JSX fixture. */

const css = `@import "tailwindcss" source(none);
@import "@iamnalinor/better-judge/ui/source.css";

/* Measure resting styles without sampling the pointer's transition. */
button {
  transition: none !important;
}

:root {
  --ink: #123456;
  --paper: #fff;
  --ex: #147d52;
}

@theme inline {
  --color-ink: var(--ink);
  --color-paper: var(--paper);
}

@theme {
  --text-subhead: 15px;
  --radius-md: 8px;
}
`;

const fixtures = {
  "app.css": css,
  "index.html": `<!doctype html><meta charset="utf-8"><title>Installed Better Judge</title>
<link rel="stylesheet" href="/app.css"><div id="root"></div>
<script type="module" src="/client.tsx"></script>
`,
  "client.tsx": hasMonaco ? client + preload : client,
  "vite.config.mjs": `import tailwindcss from "@tailwindcss/vite";
export default { build: { manifest: true }, plugins: [tailwindcss()] };
`,
};

const typecheck = (cwd: string): void => {
  execFileSync(
    process.execPath,
    [
      "node_modules/typescript/bin/tsc",
      "--noEmit",
      "--strict",
      "--target",
      "ESNext",
      "--module",
      "ESNext",
      "--moduleResolution",
      "Bundler",
      "--jsx",
      "react-jsx",
      "client.tsx",
    ],
    { cwd, stdio: "inherit" },
  );
};

const assertComputedStyles = async (page: Page): Promise<void> => {
  const button = await page.getByRole("button", { name: "Run" }).evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      background: style.backgroundColor,
      display: style.display,
      height: style.height,
      minHitHeight: getComputedStyle(element, "::after").minHeight,
      radius: style.borderRadius,
      size: style.fontSize,
    };
  });
  assert.deepEqual(button, {
    background: "rgb(18, 52, 86)",
    display: "inline-flex",
    height: "40px",
    minHitHeight: "44px",
    radius: "8px",
    size: "15px",
  });
  const chip = await page.locator(".bj-vchip").evaluate((element) => {
    const style = getComputedStyle(element);
    return { background: style.backgroundColor, display: style.display, height: style.height };
  });
  assert.deepEqual(chip, {
    background: "rgb(34, 96, 63)",
    display: "inline-flex",
    height: "24px",
  });
  const math = await page.locator(".math-display .katex-display").evaluate(async (element) => {
    await document.fonts.ready;
    return {
      fontLoaded: [...document.fonts].some(
        (font) => font.family === "KaTeX_Main" && font.status === "loaded",
      ),
      margin: getComputedStyle(element).margin,
    };
  });
  assert.deepEqual(math, { fontLoaded: true, margin: "0px" });
};

const assertLoginNavigation = async (page: Page): Promise<void> => {
  await page.getByRole("link", { name: "Login" }).click();
  const login = page.getByRole("main");
  await login
    .locator('form input[type="password"]')
    .or(login.filter({ hasText: /^Вход в Better Judge$/u }))
    .waitFor();
  assert.equal(await page.locator("output").textContent(), "/judge/login");
};

const editorChunk = (cwd: string): string | undefined => {
  if (!hasMonaco) {
    return undefined;
  }
  const file = path.join(cwd, "dist/.vite/manifest.json");
  const chunks = z
    .record(z.string(), z.object({ file: z.string(), name: z.string().optional() }))
    .parse(JSON.parse(readFileSync(file, "utf8")));
  const editor = Object.values(chunks).find((chunk) => chunk.name === "editor.api");
  assert.ok(editor !== undefined, "Expected a separate Monaco API chunk in the installed app.");
  return editor.file;
};

const assertPreload = async (page: Page, url: string): Promise<void> => {
  const loaded = await page.evaluate(
    (src) => globalThis.performance.getEntriesByName(src).length,
    url,
  );
  assert.equal(loaded, 0, "Monaco was already loaded before preloadMonaco().");
  const response = page.waitForResponse(url, { timeout: 10_000 });
  await page.locator("body").dispatchEvent("preload-monaco");
  const chunk = await response;
  assert.ok(chunk.ok());
  assert.equal(await chunk.finished(), null);
  console.log(`Loaded ${url} on preloadMonaco().`);
};

const verifyBrowser = async (
  engine: BrowserType,
  url: string,
  editor: string | undefined,
): Promise<void> => {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => {
      errors.push(error.message);
    });
    page.on("response", (response) => {
      if (!response.ok() && response.status() !== 304) {
        errors.push(`${response.status()} ${response.url()}`);
      }
    });
    await page.goto(url);
    await page.getByText("Контесты", { exact: true }).waitFor();
    await page.mouse.move(1000, 600);
    await assertComputedStyles(page);
    await assertLoginNavigation(page);
    if (editor !== undefined) {
      await assertPreload(page, new URL(editor, url).href);
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
};

export const verifyUi = async (cwd: string): Promise<void> => {
  for (const [file, contents] of Object.entries(fixtures)) {
    writeFileSync(path.join(cwd, file), contents);
  }
  typecheck(cwd);
  execFileSync(
    process.execPath,
    ["node_modules/vite/bin/vite.js", "build", "--logLevel", "error"],
    {
      cwd,
      stdio: "inherit",
    },
  );
  const server = await preview({
    configFile: false,
    logLevel: "error",
    preview: { host: "127.0.0.1", port: 0 },
    root: cwd,
  });
  try {
    const url = server.resolvedUrls?.local[0];
    assert.ok(typeof url === "string" && url.length > 0);
    const editor = editorChunk(cwd);
    for (const engine of [chromium, webkit]) {
      await verifyBrowser(engine, url, editor);
    }
    console.log(
      "Chromium and WebKit verified the installed button, verdict chip, KaTeX fonts and lazy routes.",
    );
  } finally {
    await server.close();
  }
};
