import "../../zod-config.ts";
import "../../styles.css";

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { AppRoot, ForeignPage } from "../../app/app-root.tsx";
import { connectToPage, isEmbedded, isFrameAllowed, notifyPage } from "../../app/embedding.ts";
import { reportFailure } from "../../domain/diagnostic.ts";
import { parseAppAddress } from "../../domain/app-address.ts";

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

const start = async (): Promise<void> => {
  if (isEmbedded) {
    if (parsed.kind !== "ok" || !(await isFrameAllowed(parsed.address))) {
      fail();
      root.render(<ForeignPage />);
      return;
    }
    connectToPage(parsed.address);
  }
  root.render(
    <StrictMode>
      <AppRoot parsed={parsed} />
    </StrictMode>,
  );
};

void start().catch(fail);
