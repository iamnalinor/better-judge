import { createRoot, type Root } from "react-dom/client";

import { ErrorPanel } from "@better-judge/ui";

let diagnostics: Root | undefined;
const failures = new Map<string, string>();

/** One outlet per app document. A recovered draft must not clear an unrelated setting failure. */
export const reportAppFailure = (
  source: "app" | "first-sign-in" | "storage",
  failure?: string,
): void => {
  if (failure === undefined) {
    failures.delete(source);
  } else {
    failures.set(source, failure);
  }
  if (diagnostics === undefined) {
    const outlet = document.createElement("div");
    document.body.prepend(outlet);
    diagnostics = createRoot(outlet);
  }
  diagnostics.render(
    failures.size === 0 ? null : (
      <ErrorPanel compact summary={[...failures.values()].join("\n")} title="Better Judge" />
    ),
  );
};
