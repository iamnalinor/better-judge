/** detect.js and page.js run separately in this document's isolated world. */
type DocumentState = {
  readonly token: string;
  host?: HTMLElement | undefined;
};

const world = globalThis as { betterJudgeDocument?: DocumentState };
export const pageState = (world.betterJudgeDocument ??= { token: crypto.randomUUID() });

export const isReplaced = (): boolean => pageState.host?.isConnected === true;
