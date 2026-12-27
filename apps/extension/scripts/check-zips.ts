import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { z } from "zod";

import { type Browser, checkManifestDir } from "./check-manifest.ts";
import { checkNoRemoteDir } from "./check-no-remote.ts";

const EXTENSION = path.join(import.meta.dirname, "..");
const RELEASE = path.join(EXTENSION, "dist");
const WEB_EXT = path.join(EXTENSION, "node_modules/.bin/web-ext");

const packageSchema = z.object({ version: z.string().min(1) });

/** Exact archive filename that `wxt zip` produces for a release build. */
export const releaseZipPath = (
  version: string,
  browser: Browser,
  directory: string = RELEASE,
): string => path.join(directory, `better-judge-${version}-${browser}.zip`);

/** Unpacks one store ZIP into a temporary directory and checks its actual contents. */
export const checkPackageZip = (
  zipPath: string,
  browser: Browser,
  { runWebExtLint = true }: { readonly runWebExtLint?: boolean } = {},
): void => {
  if (!existsSync(zipPath)) {
    throw new Error(`Build the store archive first: ${zipPath} is missing`);
  }
  const unpacked = mkdtempSync(path.join(tmpdir(), `better-judge-${browser}-zip-`));
  try {
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- System unzip is invoked by fixed name without a shell.
    execFileSync("unzip", ["-q", zipPath, "-d", unpacked]);
    checkManifestDir(unpacked, browser);
    checkNoRemoteDir(unpacked, browser);
    if (browser === "firefox" && runWebExtLint) {
      execFileSync(WEB_EXT, ["lint", "--source-dir", unpacked], { stdio: "inherit" });
    }
  } finally {
    rmSync(unpacked, { recursive: true, force: true });
  }
};

if (import.meta.main) {
  const raw = readFileSync(path.join(EXTENSION, "package.json"), "utf8");
  const pkg = packageSchema.parse(JSON.parse(raw));
  for (const browser of ["chrome", "firefox"] as const) {
    checkPackageZip(releaseZipPath(pkg.version, browser), browser);
  }
}
