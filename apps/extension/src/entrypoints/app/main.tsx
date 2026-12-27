import "../../zod-config.ts";
import "../../styles.css";

import { browser } from "@wxt-dev/browser";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import type { Credentials } from "@better-judge/contract";

import { AppRoot, ForeignPage } from "../../app/app-root.tsx";
import {
  connectToPage,
  isEmbedded,
  isFrameAllowed,
  notifyPage,
  takeFilledLogin,
} from "../../app/embedding.ts";
import { parseAppAddress } from "../../domain/app-address.ts";
import { THEME_KEY } from "../../domain/app-keys.ts";
import { reportFailure } from "../../domain/diagnostic.ts";
import { createMemoryStorage, openAppStorage } from "../../storage/app-storage.ts";
import { createOnce } from "../../storage/once.ts";

const container = document.querySelector("#root");
if (container === null) {
  throw new Error("Root container #root not found");
}

const parsed = parseAppAddress(location.search);

const fail = (error?: unknown): void => {
  if (isEmbedded && parsed.kind === "ok") {
    notifyPage(parsed.address, "better-judge:failed");
  }
  if (error !== undefined) {
    reportFailure("app.html", error);
  }
};
const root = createRoot(container, { onUncaughtError: fail });
/** From here on nothing in the frame touches the storage that Chrome may forbid there. */
const installStorage = async (): Promise<void> => {
  const local = await openAppStorage(browser);
  Object.defineProperties(globalThis, {
    localStorage: { value: local },
    ...(isEmbedded && { sessionStorage: { value: createMemoryStorage() } }),
  });
  const theme = local.getItem(THEME_KEY);
  if (theme !== null) {
    document.documentElement.dataset["theme"] = theme;
  }
};

const start = async (): Promise<void> => {
  let takeLogin = createOnce<Credentials>();
  if (isEmbedded) {
    if (parsed.kind !== "ok" || !(await isFrameAllowed(parsed.address))) {
      fail();
      root.render(<ForeignPage />);
      return;
    }
    const [filled] = await Promise.all([takeFilledLogin(parsed.address), installStorage()]);
    takeLogin = createOnce(filled);
    connectToPage(parsed.address);
  } else {
    await installStorage();
  }
  root.render(
    <StrictMode>
      <AppRoot parsed={parsed} takeLogin={takeLogin} />
    </StrictMode>,
  );
};

void start().catch(fail);
