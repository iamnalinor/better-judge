import "../../zod-config.ts";
import "../../styles.css";

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { AppRoot } from "../../app/app-root.tsx";
import { parseAppAddress } from "../../domain/app-address.ts";

const container = document.querySelector("#root");
if (container === null) {
  throw new Error("Root container #root not found");
}
createRoot(container).render(
  <StrictMode>
    <AppRoot parsed={parseAppAddress(location.search)} />
  </StrictMode>,
);
