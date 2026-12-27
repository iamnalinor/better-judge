import type { Browser } from "@wxt-dev/browser";

const ICON_SIZES = [16, 32] as const;

const readIcon = async (size: number, url: string): Promise<ImageData> => {
  const response = await fetch(url);
  const bitmap = await createImageBitmap(await response.blob());
  const context = new OffscreenCanvas(size, size).getContext("2d");
  if (context === null) {
    throw new Error("Canvas is unavailable");
  }
  context.drawImage(bitmap, 0, 0, size, size);
  return context.getImageData(0, 0, size, size);
};

/** These declarative events are callback-only. lastError exists only inside the callback. */
export const updateIconRules = async (
  runtime: { readonly lastError?: undefined | { readonly message?: string | undefined } },
  apply: (done: () => void) => void,
): Promise<void> => {
  await new Promise<void>((resolve, reject) => {
    apply(() => {
      const error = runtime.lastError;
      if (error === undefined) {
        resolve();
      } else {
        reject(new Error(error.message));
      }
    });
  });
};

/**
Chrome only: marks the toolbar icon on participant pages without access to any host. `SetIcon` is
used because `ShowAction` would disable the button, and with it the popup, on all other pages.
*/
export const installContestIcon = async (
  api: Pick<typeof Browser, "declarativeContent" | "runtime">,
): Promise<void> => {
  const icons = await Promise.all(
    ICON_SIZES.map(
      async (size) =>
        [size, await readIcon(size, api.runtime.getURL(`/icon/contest-${size}.png`))] as const,
    ),
  );
  const { onPageChanged, PageStateMatcher, SetIcon } = api.declarativeContent;
  await updateIconRules(api.runtime, (done) => {
    onPageChanged.removeRules(undefined, done);
  });
  await updateIconRules(api.runtime, (done) => {
    onPageChanged.addRules(
      [
        {
          conditions: [
            new PageStateMatcher({
              pageUrl: {
                schemes: ["http", "https"],
                urlMatches: String.raw`^[^?#]*/new-(client|register)(\.cgi)?([?#]|$)`,
              },
            }),
          ],
          actions: [new SetIcon({ imageData: Object.fromEntries(icons) })],
        },
      ],
      done,
    );
  });
};
