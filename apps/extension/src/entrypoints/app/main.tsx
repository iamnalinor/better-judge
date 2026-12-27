import "../../zod-config.ts";
import "../../styles.css";

import { browser } from "@wxt-dev/browser";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import type { Credentials } from "@better-judge/contract";

import { ErrorPanel } from "@better-judge/ui";

import { AppRoot, ForeignPage } from "../../app/app-root.tsx";
import {
  connectToPage,
  isEmbedded,
  isFrameAllowed,
  notifyPage,
  takeFilledLogin,
} from "../../app/embedding.ts";
import { appSearch, parseAppAddress } from "../../domain/app-address.ts";
import { THEME_KEY } from "../../domain/app-keys.ts";
import { publicRoute } from "../../domain/app-route.ts";
import { askBackground } from "../../domain/ask-background.ts";
import { diagnostic } from "../../domain/diagnostic.ts";
import { reportStartupError } from "../../startup-error.ts";
import { openAppStorage } from "../../storage/app-storage.ts";
import { createOnce } from "../../storage/once.ts";
import { createMemoryStorage } from "../../storage/web-storage.ts";

const container = document.querySelector("#root");
if (container === null) {
  throw new Error("Root container #root not found");
}

const parsed = parseAppAddress(location.search);
const search = parsed.kind === "ok" ? appSearch(parsed.address) : "";
history.replaceState(null, "", location.pathname + search + (publicRoute(location.hash) ?? ""));

const report = (failure: string | undefined): void => {
  diagnostics.render(
    failure === undefined ? null : <ErrorPanel compact summary={failure} title="Better Judge" />,
  );
};

const fail = (error?: unknown, operation = "app.html"): void => {
  if (isEmbedded && parsed.kind === "ok") {
    if (error !== undefined) {
      void reportStartupError(operation, error);
    }
    notifyPage(parsed.address, "better-judge:failed");
  }
  if (error === undefined) {
    return;
  }

  if (!isEmbedded) {
    report(diagnostic(operation, error));
  }
};
const outlet = document.createElement("div");
container.before(outlet);
const diagnostics = createRoot(outlet);
const root = createRoot(container, {
  onUncaughtError: (error) => {
    fail(error);
  },
});
/** From here on nothing in the frame touches the storage that Chrome may forbid there. */
const installStorage = async (): Promise<void> => {
  const writer = crypto.randomUUID();
  const local = await openAppStorage(browser, {
    report,
    write: async (name, value) => {
      await askBackground({ type: "app-write", name, value, writer });
    },
  });
  Object.defineProperties(globalThis, {
    localStorage: { configurable: true, value: local },
    ...(isEmbedded && { sessionStorage: { configurable: true, value: createMemoryStorage() } }),
  });
  const theme = local.getItem(THEME_KEY);
  if (theme === "dark" || theme === "light") {
    document.documentElement.dataset["theme"] = theme;
  }
};

const start = async (): Promise<void> => {
  let takeLogin = createOnce<Credentials>();
  if (isEmbedded) {
    const filled =
      parsed.kind === "ok" &&
      (await isFrameAllowed(parsed.address)) &&
      (await takeFilledLogin(parsed.address));
    if (filled === false) {
      // Any page can insert the app. That is not a failure of the extension to report.
      fail();
      root.render(<ForeignPage />);
      return;
    }
    takeLogin = createOnce(filled === true ? undefined : filled);
  }
  try {
    await installStorage();
  } catch (error) {
    fail(error, "storage.local.get");
    return;
  }
  if (isEmbedded && parsed.kind === "ok") {
    connectToPage(parsed.address);
  }
  root.render(
    <StrictMode>
      <AppRoot parsed={parsed} takeLogin={takeLogin} />
    </StrictMode>,
  );
};

void start().catch(fail);
