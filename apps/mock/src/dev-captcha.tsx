import { type JSX, useSyncExternalStore } from "react";

import { CaptchaModal } from "./prototype-captcha.tsx";

export const createDevCaptcha = () => {
  const listeners = new Set<() => void>();
  let settle: ((isPassed: boolean) => void) | null = null;
  const notify = (): void => {
    for (const listener of listeners) {
      listener();
    }
  };
  return {
    getSnapshot: (): boolean => settle !== null,
    subscribe: (listener: () => void): (() => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    complete: (isPassed: boolean): void => {
      settle?.(isPassed);
    },
    check: async (signal?: AbortSignal): Promise<boolean> => {
      signal?.throwIfAborted();
      settle?.(false);
      return await new Promise<boolean>((resolve) => {
        const abort = (): void => {
          settle?.(false);
        };
        settle = (passed) => {
          settle = null;
          signal?.removeEventListener("abort", abort);
          resolve(passed);
          notify();
        };
        signal?.addEventListener("abort", abort, { once: true });
        notify();
      });
    },
  };
};

export const DevCaptchaDialog = ({
  captcha,
}: {
  readonly captcha: ReturnType<typeof createDevCaptcha>;
}): JSX.Element | null => {
  const isOpen = useSyncExternalStore(captcha.subscribe, captcha.getSnapshot);
  return (
    <CaptchaModal
      isOpen={isOpen}
      onClose={() => {
        captcha.complete(false);
      }}
      onPass={() => {
        captcha.complete(true);
      }}
    />
  );
};
