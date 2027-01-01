import { type JSX, useSyncExternalStore } from "react";

import { Button, CaptchaModal } from "@better-judge/ui";

import { useAppMessages } from "./messages.ts";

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
  const m = useAppMessages();
  const isOpen = useSyncExternalStore(captcha.subscribe, captcha.getSnapshot);
  return (
    <CaptchaModal
      onClose={() => {
        captcha.complete(false);
      }}
      open={isOpen}
      renderWidget={() => (
        <Button
          className="w-full"
          onClick={() => {
            captcha.complete(true);
          }}
          variant="primary"
        >
          {m.captcha}
        </Button>
      )}
    />
  );
};
