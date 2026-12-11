// eslint-disable-next-line import-x/no-extraneous-dependencies -- Bun provides this built-in module.
import { semver } from "bun";
import { z } from "zod";

// eslint-disable-next-line import-x/no-relative-packages -- Check the version of the package being published.
import manifest from "../packages/better-judge/package.json" with { type: "json" };
import { validateVersion } from "./version.ts";

const metadata = z.object({
  "dist-tags": z.object({ latest: z.string().optional(), next: z.string().optional() }),
});

// GitHub queues releases by arrival, which need not match SemVer order.
export const checkRelease = async (
  version: string,
  tag: "latest" | "next",
  response: Response,
): Promise<void> => {
  if (response.status === 404) {
    // The first publish has no registry metadata yet.
    return;
  }
  if (!response.ok) {
    throw new Error(`Cannot check ${tag}: registry returned ${response.status}.`);
  }
  const data: unknown = await response.json();
  const current = metadata.parse(data)["dist-tags"][tag];
  if (
    current !== undefined &&
    semver.order(validateVersion(version), validateVersion(current)) <= 0
  ) {
    throw new Error(`Refusing to move ${tag} from ${current} to ${version}.`);
  }
};

if (import.meta.main) {
  const tag = z.enum(["latest", "next"]).parse(process.env["DIST_TAG"]);
  const token = z.string().min(1).parse(process.env["NODE_AUTH_TOKEN"]);
  const url = "https://npm.pkg.github.com/@iamnalinor%2fbetter-judge";
  const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  await checkRelease(manifest.version, tag, response);
}
