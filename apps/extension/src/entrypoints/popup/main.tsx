import "../../styles.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { ExtensionLanguage } from "../../language.tsx";
import { PopupView } from "../../popup/popup-view.tsx";

const container = document.querySelector("#root");
if (container === null) {
  throw new Error("Root container #root not found");
}
createRoot(container).render(
  <StrictMode>
    <ExtensionLanguage>
      <PopupView />
    </ExtensionLanguage>
  </StrictMode>,
);
