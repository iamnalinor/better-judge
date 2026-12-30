import { createRoot, type Root } from "react-dom/client";

import { ErrorPanel } from "@better-judge/ui";

const diagnostics: { root?: Root } = {};
const failures = new Map<string, string>();

/** One outlet per app document. A successful save must not clear an unrelated setting failure. */
export const reportAppFailure = (
  source: "account" | "app" | "first-sign-in" | "storage",
  failure?: string,
): void => {
  if (failure !== undefined) {
    failures.set(source, failure);
  } else if (!failures.delete(source)) {
    return;
  }
  if (diagnostics.root === undefined) {
    const outlet = document.createElement("div");
    document.body.prepend(outlet);
    diagnostics.root = createRoot(outlet);
  }
  diagnostics.root.render(
    failures.size === 0 ? null : (
      <ErrorPanel compact summary={[...failures.values()].join("\n")} title="Better Judge" />
    ),
  );
};
