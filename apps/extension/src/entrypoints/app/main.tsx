import "../../zod-config.ts";
import "../../styles.css";

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { AppRoot, ForeignPage } from "../../app/app-root.tsx";
import { connectToPage, isEmbedded, isFrameAllowed } from "../../app/embedding.ts";
import { parseAppAddress } from "../../domain/app-address.ts";

const container = document.querySelector("#root");
if (container === null) {
  throw new Error("Root container #root not found");
}
const root = createRoot(container);
const parsed = parseAppAddress(location.search);

const start = async (): Promise<void> => {
  if (isEmbedded) {
    if (parsed.kind !== "ok" || !(await isFrameAllowed(parsed.address))) {
      root.render(<ForeignPage />);
      return;
    }
    void connectToPage(parsed.address);
  }
  root.render(
    <StrictMode>
      <AppRoot parsed={parsed} />
    </StrictMode>,
  );
};

void start();
