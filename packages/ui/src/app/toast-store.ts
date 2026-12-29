import type { Messages } from "../i18n/messages.ts";

type ToastText = ((messages: Messages) => string) | string;
export type ToastTone = "error" | "info" | "success" | "warning";

export type ToastAction = {
  readonly label: string;
  readonly href?: string;
  readonly onClick?: () => void;
};

export type ToastItem = {
  readonly id: string;
  readonly title: ToastText;
  readonly shouldWrapTitle?: boolean;
  readonly detail?: ToastText;
  readonly shouldWrapDetail?: boolean;
  readonly tone: ToastTone;
  readonly durationMs?: number;
  readonly action?: ToastAction;
  /** Makes the whole notice one button. */
  readonly onOpen?: () => void;
};

export type ToastInput = {
  readonly title: ToastText;
  readonly shouldWrapTitle?: boolean;
  readonly detail?: ToastText;
  readonly shouldWrapDetail?: boolean;
  readonly tone?: ToastTone;
  readonly durationMs?: number;
  readonly action?: ToastAction;
  readonly onOpen?: () => void;
};

export type ToastStore = {
  readonly push: (input: ToastInput) => string;
  readonly dismiss: (id: string) => void;
  readonly clear: () => void;
  readonly getSnapshot: () => readonly ToastItem[];
  readonly subscribe: (listener: () => void) => () => void;
};

export const resolveToast = (
  item: ToastItem,
  m: Messages,
): Omit<ToastItem, "detail" | "title"> & {
  readonly title: string;
  readonly detail: string | undefined;
} => ({
  ...item,
  title: typeof item.title === "function" ? item.title(m) : item.title,
  detail: typeof item.detail === "function" ? item.detail(m) : item.detail,
});
const DEFAULT_TOAST_DURATION_MS = 4500;

export const createToastStore = (): ToastStore => {
  let items: readonly ToastItem[] = [];
  let nextSeq = 1;
  const listeners = new Set<() => void>();

  const emit = (): void => {
    for (const listener of listeners) {
      listener();
    }
  };

  const push = (input: ToastInput): string => {
    const id = `bj-toast-${nextSeq}`;
    nextSeq += 1;
    const item: ToastItem = {
      id,
      title: input.title,
      ...(input.shouldWrapTitle === true && { shouldWrapTitle: true }),
      ...(input.shouldWrapDetail === true && { shouldWrapDetail: true }),
      tone: input.tone ?? "info",
      durationMs: input.durationMs ?? DEFAULT_TOAST_DURATION_MS,
      ...(input.detail !== undefined && { detail: input.detail }),
      ...(input.action !== undefined && { action: input.action }),
      ...(input.onOpen !== undefined && { onOpen: input.onOpen }),
    };
    items = [...items, item];
    emit();
    return id;
  };

  const dismiss = (id: string): void => {
    const next = items.filter((item) => item.id !== id);
    if (next.length === items.length) {
      return;
    }
    items = next;
    emit();
  };

  const clear = (): void => {
    if (items.length === 0) {
      return;
    }
    items = [];
    emit();
  };

  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  return {
    push,
    dismiss,
    clear,
    getSnapshot: () => items,
    subscribe,
  };
};
