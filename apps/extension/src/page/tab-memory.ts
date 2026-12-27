import { createMemoryStorage } from "../storage/web-storage.ts";

/**
`sessionStorage` of the judge page. With all cookies forbidden Chrome throws an error as soon as a
script touches it. Then the notes last as long as the page.
*/
const openTabMemory = (): Pick<Storage, "getItem" | "removeItem" | "setItem"> => {
  try {
    return sessionStorage;
  } catch {
    // Separate injections of detect.js and page.js share this document's isolated world.
    const world = globalThis as { betterJudgeMemory?: Storage };
    world.betterJudgeMemory ??= createMemoryStorage();
    return world.betterJudgeMemory;
  }
};

export const tabMemory = openTabMemory();
