import { test as base } from "@playwright/test";
import { z } from "zod";

/** Horizontal offset of the open button in the closed shadow root. */
export const BANNER_BUTTON_OFFSET = 60;

/** The part of the tests that does not depend on the browser: the address of the stand. */
export const standTest = base.extend<{ readonly judge: string }>({
  // eslint-disable-next-line no-empty-pattern -- Playwright requires a destructured first argument.
  judge: async ({}, use, info) => {
    await use(z.string().parse(info.project.metadata["origin"]));
  },
});

/** A correct solution of the first problem. The marker keeps eJudge from calling it a duplicate. */
export const solution = (marker: string): string =>
  `# ${marker}\na, b = map(int, input().split())\nprint(a + b)\n`;
