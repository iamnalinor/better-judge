import type { JSX, ReactNode } from "react";

import { ArrowLeft, ArrowRight } from "./icons.tsx";

const isApplePlatform = (): boolean =>
  typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.userAgent);

export const IS_MAC: boolean = isApplePlatform();

export const KEY_LABELS: {
  readonly mod: string;
  readonly ctrl: string;
  readonly shift: string;
  readonly alt: string;
  readonly enter: string;
} = IS_MAC
  ? { mod: "⌘", ctrl: "⌃", shift: "⇧", alt: "⌥", enter: "↩" }
  : { mod: "Ctrl", ctrl: "Ctrl", shift: "Shift", alt: "Alt", enter: "Enter" };

export const SHORTCUTS: {
  readonly run: readonly string[];
  readonly submit: readonly string[];
  readonly addTest: readonly string[];
} = {
  run: [KEY_LABELS.mod, KEY_LABELS.enter],
  submit: [KEY_LABELS.mod, KEY_LABELS.shift, KEY_LABELS.enter],
  addTest: IS_MAC ? [KEY_LABELS.ctrl, "N"] : [KEY_LABELS.ctrl, KEY_LABELS.alt, "N"],
};

export const keysText = (keys: readonly string[]): string => keys.join(IS_MAC ? "" : "+");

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

export const Kbd = ({ keys }: KbdProps): JSX.Element => (
  <span aria-label={keysText(keys)} className="inline-flex gap-1">
    {keys.map((keyLabel) => {
      const { content, isSquare } = keyCapContent(keyLabel);
      return (
        <kbd
          className={`inline-flex items-center justify-center rounded-[5px] border border-b-2 border-rule2 bg-card font-sans text-caption font-semibold text-muted ${isSquare ? "size-[22px] p-0" : "h-[22px] min-w-[22px] px-1.5"}`}
          key={keyLabel}
        >
          {content}
        </kbd>
      );
    })}
  </span>
);
