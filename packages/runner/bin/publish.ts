import { link, mkdir, mkdtemp, readdir, rename, rm, unlink } from "node:fs/promises";
import path from "node:path";

type Change = { source: string; target: string; previous?: string };

async function prepare(staging: string, dir: string): Promise<Change[]> {
  // Publish content-addressed chunks before their manifests. Leave all other files alone.
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- The CLI created this staging directory.
  const names = await readdir(staging);
  const changes: Change[] = [];
  const ordered = names.toSorted((a, b) => Number(b.endsWith(".gz")) - Number(a.endsWith(".gz")));
  for (const name of ordered) {
    const source = path.join(staging, name);
    const target = path.join(dir, name);
    const previous = path.join(staging, `${name}.previous`);
    try {
      // A hard link preserves the previous file without a gap in its availability.
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- Both paths use the generated asset basename.
      await link(target, previous);
      changes.push({ source, target, previous });
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) {
        throw error;
      }
      changes.push({ source, target });
    }
  }
  return changes;
}

async function install(staging: string, dir: string, installed: Change[]): Promise<void> {
  const changes = await prepare(staging, dir);
  for (const change of changes) {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Both paths use the generated asset basename.
    await rename(change.source, change.target);
    installed.push(change);
  }
}

async function rollback(installed: Change[]): Promise<unknown[]> {
  const failures: unknown[] = [];
  for (const { target, previous } of installed.toReversed()) {
    try {
      if (previous === undefined) {
        // eslint-disable-next-line security/detect-non-literal-fs-filename -- Only files installed by this invocation are removed.
        await unlink(target);
      } else {
        // eslint-disable-next-line security/detect-non-literal-fs-filename -- Restore the saved link at its original path.
        await rename(previous, target);
      }
    } catch (error) {
      failures.push(error);
    }
  }
  return failures;
}

export async function publish(
  dir: string,
  build: (staging: string) => Promise<void>,
): Promise<void> {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- The destination is the CLI argument.
  await mkdir(dir, { recursive: true });
  const staging = await mkdtemp(path.join(dir, ".runner-"));
  const installed: Change[] = [];
  let shouldClean = true;
  try {
    await build(staging);
    await install(staging, dir, installed);
  } catch (error) {
    const failures = await rollback(installed);
    if (failures.length > 0) {
      shouldClean = false;
      throw new AggregateError(
        failures,
        `Cannot restore runner assets. Backups retained in ${staging}`,
        { cause: error },
      );
    }
    throw error;
  } finally {
    if (shouldClean) {
      await rm(staging, { recursive: true, force: true });
    }
  }
}
