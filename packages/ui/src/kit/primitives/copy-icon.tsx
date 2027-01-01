import { type JSX, type RefObject, useEffect, useRef, useState } from "react";

import { diagnosticErrorText, redactDiagnosticSecrets } from "@better-judge/contract";

import { localizeDiagnostic } from "../../app/safe-error.ts";
import { type Messages, useMessages } from "../../i18n/messages.ts";
import { Check, Copy } from "./icons.tsx";

type CopyIconProps = {
  readonly text: string;
  readonly title?: string;
  readonly compact?: boolean;
  readonly variant?: "error-panel";
  readonly copySource?: RefObject<HTMLElement | null>;
};

/** Blocks of a container hold the same text without the line breaks that separate them. */
const withoutWhitespace = (value: string): string => value.replaceAll(/\s/gu, "");

const selectCopyText = (node: HTMLElement | null | undefined, text: string): void => {
  if (node?.isConnected !== true) {
    return;
  }
  const expected = withoutWhitespace(text);
  if (expected === "" || withoutWhitespace(node.textContent) !== expected) {
    return;
  }
  const selection = document.getSelection();
  if (selection === null) {
    return;
  }
  const range = document.createRange();
  range.selectNodeContents(node);
  selection.removeAllRanges();
  selection.addRange(range);
};

const writeClipboard = async (m: Messages, text: string): Promise<string | undefined> => {
  try {
    const browser: Partial<Navigator> = navigator;
    const clipboard = browser.clipboard;
    if (typeof clipboard?.writeText !== "function") {
      return m.clipboardUnavailable;
    }
    await clipboard.writeText(text);
    return undefined;
  } catch (error) {
    const reason =
      error instanceof DOMException
        ? [error.name, error.message].filter(Boolean).join(": ")
        : diagnosticErrorText(error);
    return localizeDiagnostic(redactDiagnosticSecrets(reason ?? m.noReason), m);
  }
};

const useCopyStatus = (text: string, copySource: CopyIconProps["copySource"]) => {
  const m = useMessages();
  const [isCopied, setIsCopied] = useState(false);
  const timerRef = useRef<null | ReturnType<typeof setTimeout>>(null);
  const attemptRef = useRef(0);

  useEffect(() => {
    return () => {
      attemptRef.current += 1;
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  const handleCopy = async (): Promise<void> => {
    const attempt = ++attemptRef.current;
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setIsCopied(false);
    const failure = await writeClipboard(m, text);
    if (attempt !== attemptRef.current) {
      return;
    }
    if (failure !== undefined) {
      globalThis.alert(m.copyFailed(failure));
      selectCopyText(copySource?.current, text);
      return;
    }
    setIsCopied(true);
    timerRef.current = setTimeout(() => {
      setIsCopied(false);
      timerRef.current = null;
    }, 1600);
  };

  return { handleCopy, isCopied };
};

const copyAppearance = {
  compact: { icon: 13, button: "size-6", copy: "bj-icon-swap", check: "bj-icon-swap text-ok" },
  regular: { icon: 15, button: "size-8", copy: "bj-icon-swap", check: "bj-icon-swap text-ok" },
  "error-panel": { icon: 14, button: "size-7 hover:text-ink", copy: undefined, check: undefined },
} as const;

const CopyButton = ({ compact, copySource, text, title, variant }: CopyIconProps): JSX.Element => {
  const m = useMessages();
  const { handleCopy, isCopied } = useCopyStatus(text, copySource);
  const label = isCopied ? m.copied : (title ?? m.copyCode);
  const appearance = copyAppearance[variant ?? (compact === true ? "compact" : "regular")];
  return (
    <span className="relative flex shrink-0">
      <button
        aria-label={label}
        className={`bj-press hit-44 relative flex items-center justify-center rounded-md border-0 bg-transparent text-muted not-disabled:hover:bg-wash ${appearance.button}`}
        onClick={() => {
          void handleCopy();
        }}
        title={label}
        type="button"
      >
        {isCopied ? (
          <Check className={appearance.check} size={appearance.icon} />
        ) : (
          <Copy className={appearance.copy} size={appearance.icon} />
        )}
      </button>
      {variant === "error-panel" && (
        <span className="sr-only" role="status">
          {isCopied ? m.copied : ""}
        </span>
      )}
    </span>
  );
};

/** Keeps feedback tied to the text used in that clipboard attempt. */
export const CopyIcon = (props: CopyIconProps): JSX.Element => (
  <CopyButton key={props.text} {...props} />
);
