/** detect.js and page.js run separately in this document's isolated world. */
type DocumentState = {
  readonly token: string;
  writer?: string | undefined;
  host?: HTMLElement | undefined;
};

const world = globalThis as { betterJudgeDocument?: DocumentState };
export const pageState: DocumentState = (world.betterJudgeDocument ??= {
  token: crypto.getRandomValues(new Uint32Array(4)).join("-"),
});

export const isReplaced = (): boolean => pageState.host?.isConnected === true;
