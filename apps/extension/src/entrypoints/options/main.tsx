import "../../styles.css";

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { SettingsView } from "../../settings/settings-view.tsx";

const container = document.querySelector("#root");
if (container === null) {
  throw new Error("Root container #root not found");
}
createRoot(container).render(
  <StrictMode>
    <SettingsView />
  </StrictMode>,
);
