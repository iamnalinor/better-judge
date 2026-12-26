import { globSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, vi } from "vitest";

import { requestHostAccess } from "../src/permissions/request-access.ts";

const root = path.join(import.meta.dirname, "../src");
// eslint-disable-next-line security/detect-non-literal-fs-filename -- The names come from a listing of our own sources.
const read = (file: string) => readFileSync(path.join(root, file), "utf8");

test("the browser is asked before the call returns", async () => {
  const permissions = { request: vi.fn<() => Promise<boolean>>().mockResolvedValue(true) };
  const answer = requestHostAccess({ permissions }, "https://judge.example/*");
  expect(permissions.request).toHaveBeenCalledExactlyOnceWith({
    origins: ["https://judge.example/*"],
  });
  await expect(answer).resolves.toBe("granted");
});

test("only one file calls permissions.request", () => {
  const callers = globSync("**/*.{ts,tsx}", { cwd: root }).filter((file) =>
    /permissions\s*(?:\?\.|\.)\s*request\b/u.test(read(file)),
  );
  expect(callers).toEqual([path.join("permissions", "request-access.ts")]);
});

test("the request is the first action of the only click handler that makes it", () => {
  const users = globSync("**/*.{ts,tsx}", { cwd: root }).filter((file) =>
    read(file).includes("requestHostAccess("),
  );
  expect(users).toEqual([path.join("permissions", "access-button.tsx")]);
  expect(read("permissions/access-button.tsx")).toMatch(
    /onClick=\{async \(\) => \{\s*const decision = requestHostAccess\(/u,
  );
});
