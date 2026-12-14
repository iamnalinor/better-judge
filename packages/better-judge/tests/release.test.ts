import { spawnSync } from "node:child_process";
import { expect, test } from "vitest";

// Run the actual Bun SemVer comparison with an offline registry response.
const check = `
  import { checkRelease } from "./scripts/check-release.ts";
  const [version, tag, status] = process.argv.slice(1);
  const tags = { latest: "1.2.3", next: "2.0.0-alpha.10" };
  await checkRelease(version, tag, Response.json({ "dist-tags": tags }, { status: Number(status) }));
`;

test.each([
  { version: "1.2.2", tag: "latest", status: 200, message: "Refusing to move latest" },
  { version: "1.2.3", tag: "latest", status: 200, message: "Refusing to move latest" },
  { version: "1.2.4", tag: "latest", status: 200, message: "" },
  { version: "2.0.0-alpha.9", tag: "next", status: 200, message: "Refusing to move next" },
  { version: "2.0.0-alpha.11", tag: "next", status: 200, message: "" },
  { version: "0.1.0-alpha.1", tag: "next", status: 404, message: "" },
  { version: "1.2.4", tag: "latest", status: 403, message: "Cannot check latest" },
])("checks $version against $tag (HTTP $status)", ({ version, tag, status, message }) => {
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- Use the project Bun toolchain.
  const result = spawnSync("bun", ["-e", check, version, tag, String(status)], {
    encoding: "utf8",
  });
  expect(result.stderr).toContain(message);
  expect(result.status).toBe(message === "" ? 0 : 1);
});
