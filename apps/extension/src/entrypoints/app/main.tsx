import "../../zod-config.ts";
import "../../styles.css";
import { browser } from "@wxt-dev/browser";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import type { Credentials } from "@better-judge/contract";

import type { SiteParticipant } from "../../domain/filled-login.ts";

import { AppRoot, ForeignPage } from "../../app/app-root.tsx";
import { reportAppFailure } from "../../app/diagnostics.tsx";
import {
  connectToPage,
  isEmbedded,
  isFrameAllowed,
  notifyPage,
  takeFilledLogin,
} from "../../app/embedding.ts";
import { writer } from "../../app/password-offer.ts";
import { isAllSaved } from "../../app/unsaved.ts";
import { appSearch, parseAppAddress } from "../../domain/app-address.ts";
import { accountStorageKey, THEME_KEY } from "../../domain/app-keys.ts";
import { publicRoute } from "../../domain/app-route.ts";
import { hasConfirmed } from "../../domain/ask-background.ts";
import { diagnostic } from "../../domain/diagnostic.ts";
import { isRecord } from "../../domain/messages.ts";
import { ExtensionLanguage } from "../../language.tsx";
import { reportStartupError } from "../../startup-error.ts";
import { installAccountMirror } from "../../storage/account-mirror.ts";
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
    reportAppFailure("app", diagnostic(operation, error));
  }
};
const root = createRoot(container, {
  onUncaughtError: (error) => {
    fail(error);
  },
});
const warnBeforeLeaving = (event: BeforeUnloadEvent): void => {
  event.preventDefault();
};

const liveAttempts = new Set<string>();

const hasQuestionOwner = async (
  attempt: string,
  operation: "check" | "claim" | "release",
): Promise<boolean> => {
  if (operation === "claim") {
    liveAttempts.add(attempt);
  }
  try {
    const isConfirmed = await hasConfirmed({ type: "question-owner", attempt, operation, writer });
    if (operation === "claim" && !isConfirmed) {
      liveAttempts.delete(attempt);
    }
    return isConfirmed;
  } catch (error) {
    if (operation === "claim") {
      liveAttempts.delete(attempt);
    }
    throw error;
  } finally {
    if (operation === "release") {
      liveAttempts.delete(attempt);
    }
  }
};

/** From here on nothing in the frame touches the storage that Chrome may forbid there. */
const installStorage = async (): Promise<void> => {
  // Before the first read: the popup or background may ask at once, and silence looks like a dead document.
  browser.runtime.onMessage.addListener((message: unknown, sender, respond) => {
    if (sender.id !== browser.runtime.id || !isRecord(message) || message["writer"] !== writer) {
      return;
    }
    if (isEmbedded && message["type"] === "is-saved") {
      respond(isAllSaved());
      return;
    }
    if (message["type"] === "is-attempt-live" && typeof message["attempt"] === "string") {
      respond(liveAttempts.has(message["attempt"]));
    }
  });
  const local = await openAppStorage(browser, {
    onChange: (key) => {
      if (key.startsWith("bj:question:")) {
        globalThis.dispatchEvent(new StorageEvent("storage", { key }));
      }
    },
    onUnsaved: (active) => {
      if (active) {
        window.addEventListener("beforeunload", warnBeforeLeaving);
      } else {
        window.removeEventListener("beforeunload", warnBeforeLeaving);
      }
    },
    report: (failure) => {
      reportAppFailure("storage", failure);
    },
    write: async (name, value, expected) =>
      await hasConfirmed({
        type: "app-write",
        name,
        value,
        writer,
        ...(expected !== undefined && { expected }),
      }),
  });
  Object.assign(local, { questionOwner: hasQuestionOwner });
  if (parsed.kind === "ok") {
    await installAccountMirror(local, accountStorageKey(parsed.address.instance), (error) => {
      reportAppFailure("account", error === undefined ? undefined : (m) => m[error]);
    });
  }
  Object.defineProperties(globalThis, {
    localStorage: { configurable: true, value: local },
    ...(isEmbedded && { sessionStorage: { configurable: true, value: createMemoryStorage() } }),
  });
  const theme = local.getItem(THEME_KEY);
  if (theme === "dark" || theme === "light") {
    document.documentElement.dataset["theme"] = theme;
  }
};

const readEmbeddedHandover = async (): Promise<
  | false
  | {
      readonly siteParticipant?: SiteParticipant;
      readonly takeLogin: () => Credentials | undefined;
    }
> => {
  if (!isEmbedded) {
    return { takeLogin: createOnce<Credentials>() };
  }
  const handover =
    parsed.kind === "ok" &&
    (await isFrameAllowed(parsed.address)) &&
    (await takeFilledLogin(parsed.address, writer));
  if (handover === false) {
    return false;
  }
  if (handover === true) {
    return { takeLogin: createOnce<Credentials>() };
  }
  if ("password" in handover) {
    return {
      ...(handover.login.trim() !== "" && {
        siteParticipant: { kind: "login", value: handover.login },
      }),
      takeLogin: createOnce(handover),
    };
  }
  return { siteParticipant: handover.participant, takeLogin: createOnce<Credentials>() };
};

const start = async (): Promise<void> => {
  const handover = await readEmbeddedHandover();
  if (handover === false) {
    // Any page can insert the app. That is not a failure of the extension to report.
    fail();
    root.render(
      <ExtensionLanguage>
        <ForeignPage />
      </ExtensionLanguage>,
    );
    return;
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
      <ExtensionLanguage>
        <AppRoot
          parsed={parsed}
          takeLogin={handover.takeLogin}
          {...(handover.siteParticipant !== undefined && {
            siteParticipant: handover.siteParticipant,
          })}
        />
      </ExtensionLanguage>
    </StrictMode>,
  );
};

void start().catch(fail);
