import { readdirSync, readFileSync, unlinkSync } from "node:fs";
import path from "node:path";
import { z } from "zod";

const manifest = z.record(z.string(), z.array(z.string()));

/** Web hosts keep old chunks for open pages. The extension ships only the current two engines. */
export const pruneRunner = (directory: string): void => {
  const chunks = new Set(
    ["native", "python"].flatMap((engine) => {
      const file = path.join(directory, `${engine}.json`);
      const engines = manifest.parse(JSON.parse(readFileSync(file, "utf8")));
      return Object.values(engines).flat();
    }),
  );
  for (const file of readdirSync(directory)) {
    if (file.endsWith(".gz") && !chunks.has(file)) {
      unlinkSync(path.join(directory, file));
    }
  }
};

if (import.meta.main) {
  pruneRunner(path.join(import.meta.dirname, "../public/bj/runner"));
}
