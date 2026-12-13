import { type JSX, type ReactNode, useSyncExternalStore } from "react";

import { ArrowLeft, ArrowRight } from "./icons.tsx";

const isApplePlatform = (): boolean =>
  typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.userAgent);

type KeyboardShortcuts = {
  readonly isMac: boolean;
  readonly labels: {
    readonly mod: string;
    readonly ctrl: string;
    readonly shift: string;
    readonly alt: string;
    readonly enter: string;
  };
  readonly shortcuts: {
    readonly run: readonly string[];
    readonly submit: readonly string[];
    readonly addTest: readonly string[];
  };
  readonly keysText: (keys: readonly string[]) => string;
};

const createKeyboardShortcuts = (isMac: boolean): KeyboardShortcuts => {
  const labels = isMac
    ? { mod: "⌘", ctrl: "⌃", shift: "⇧", alt: "⌥", enter: "↩" }
    : { mod: "Ctrl", ctrl: "Ctrl", shift: "Shift", alt: "Alt", enter: "Enter" };
  return {
    isMac,
    labels,
    shortcuts: {
      run: [labels.mod, labels.enter],
      submit: [labels.mod, labels.shift, labels.enter],
      addTest: isMac ? [labels.ctrl, "N"] : [labels.ctrl, labels.alt, "N"],
    },
    keysText: (keys) => keys.join(isMac ? "" : "+"),
  };
};

const defaultKeyboard = createKeyboardShortcuts(false);
const appleKeyboard = createKeyboardShortcuts(true);
const noopUnsubscribe = (): void => undefined;
const subscribePlatform = (): (() => void) => noopUnsubscribe;
const isAppleServerPlatform = (): boolean => false;

/** Uses the same platform for server and hydration renders, then reads the client platform. */
export const useKeyboardShortcuts = (): KeyboardShortcuts =>
  useSyncExternalStore(subscribePlatform, isApplePlatform, isAppleServerPlatform)
    ? appleKeyboard
    : defaultKeyboard;

/** Client-only platform constants. Use useKeyboardShortcuts for server-rendered shortcuts. */
export const IS_MAC: boolean = isApplePlatform();

export const KEY_LABELS: KeyboardShortcuts["labels"] = (IS_MAC ? appleKeyboard : defaultKeyboard)
  .labels;

export const SHORTCUTS: KeyboardShortcuts["shortcuts"] = (IS_MAC ? appleKeyboard : defaultKeyboard)
  .shortcuts;

export const keysText: KeyboardShortcuts["keysText"] = (IS_MAC ? appleKeyboard : defaultKeyboard)
  .keysText;

const keyCapContent = (
  keyLabel: string,
): { readonly content: ReactNode; readonly isSquare: boolean } => {
  if (keyLabel === "←") {
    return { content: <ArrowLeft size={12} />, isSquare: true };
  }
  if (keyLabel === "→") {
    return { content: <ArrowRight size={12} />, isSquare: true };
  }
  return { content: keyLabel, isSquare: keyLabel.length === 1 };
};

export type KbdProps = {
  readonly keys: readonly string[];
};

/** A key cap is a hint for a physical keyboard. Below the desktop width there is usually none to press. */
export const Kbd = ({ keys }: KbdProps): JSX.Element => {
  const keyboard = useKeyboardShortcuts();
  return (
    <span aria-label={keyboard.keysText(keys)} className="hidden gap-1 lg:inline-flex">
      {keys.map((keyLabel, index) => {
        const { content, isSquare } = keyCapContent(keyLabel);
        return (
          <kbd
            className={`inline-flex items-center justify-center rounded-[5px] border border-b-2 border-rule2 bg-card font-sans text-caption font-semibold text-muted ${isSquare ? "size-[22px] p-0" : "h-[22px] min-w-[22px] px-1.5"}`}
            // eslint-disable-next-line @eslint-react/no-array-index-key -- fixed positions in a shortcut sequence
            key={`${index}:${keyLabel}`}
          >
            {content}
          </kbd>
        );
      })}
    </span>
  );
};
