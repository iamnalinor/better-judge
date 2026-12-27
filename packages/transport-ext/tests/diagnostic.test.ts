import { expect, test } from "vitest";

import { safeDiagnostic } from "../src/diagnostic.ts";

test.each(["SID=FAKE", "Cookie: test=FAKE"])(
  "keeps a copyable fallback after redacting %s",
  (message) => {
    expect(safeDiagnostic(message)).toBe("Unknown error");
  },
);
