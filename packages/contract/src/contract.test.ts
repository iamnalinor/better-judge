import { expect, expectTypeOf, it } from "vitest";

import type {
  CatalogContext,
  HttpRequest,
  LanguageId,
  LocalTestResult,
  ProblemId,
  RunDetails,
  RunId,
  Statement,
} from "./index.ts";

import { problemId } from "./refs.ts";

it("preserves opaque IDs and enforces public type boundaries", () => {
  expect(problemId("001")).toBe("001");
  expectTypeOf<{ format: "html"; body: string }>().not.toExtend<Statement>();
  expectTypeOf<{ format: "text"; body: string }>().toExtend<Statement>();
  expectTypeOf<CatalogContext>().not.toHaveProperty("user");
  expectTypeOf<ProblemId>().not.toExtend<LanguageId>();
  expectTypeOf<ProblemId>().not.toExtend<RunId>();
  expectTypeOf<HttpRequest["redirect"]>().toEqualTypeOf<"manual" | undefined>();

  expectTypeOf<Extract<RunDetails, { protocolDepth: "verdict" }>>().not.toHaveProperty("tests");
  expectTypeOf<
    Extract<RunDetails, { protocolDepth: "tests" }>["tests"][number]
  >().not.toHaveProperty("data");
  expectTypeOf<
    Extract<RunDetails, { protocolDepth: "testData" }>["tests"][number]
  >().toHaveProperty("data");
  expectTypeOf<
    Extract<LocalTestResult, { verdict: "unchecked" }>["expected"]
  >().toEqualTypeOf<undefined>();
});
