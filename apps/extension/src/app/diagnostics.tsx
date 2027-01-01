import { createRoot, type Root } from "react-dom/client";

import { ErrorPanel, localizeDiagnostic, useMessages } from "@better-judge/ui";

import { ExtensionLanguage } from "../language.tsx";
import { type AppMessages, useAppMessages } from "../messages.ts";

const diagnostics: { root?: Root } = {};
type Failure = ((m: AppMessages) => string) | string;
const failures = new Map<string, Failure>();
const Diagnostics = ({ items }: { readonly items: readonly Failure[] }) => {
  const m = useAppMessages();
  const ui = useMessages();
  const summary = items
    .map((item) => localizeDiagnostic(typeof item === "string" ? item : item(m), ui))
    .join("\n");
  return <ErrorPanel compact summary={summary} title="Better Judge" />;
};

/** One outlet per app document. A successful save must not clear an unrelated setting failure. */
export const reportAppFailure = (
  source: "account" | "app" | "first-sign-in" | "storage",
  failure?: Failure,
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
      <ExtensionLanguage>
        <Diagnostics items={[...failures.values()]} />
      </ExtensionLanguage>
    ),
  );
};
