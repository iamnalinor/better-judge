import { type JSX, useEffect, useRef, useState } from "react";

import { diagnosticErrorText, redactDiagnosticSecrets } from "@better-judge/contract";

import { Modal } from "../overlays/modal.tsx";
import { Check, Copy } from "./icons.tsx";

type CopyIconProps = {
  readonly text: string;
  readonly title?: string;
  readonly compact?: boolean;
  readonly variant?: "error-panel";
};

const CopyFailure = ({
  error,
  onClose,
  text,
}: {
  readonly error: string;
  readonly onClose: () => void;
  readonly text: string;
}): JSX.Element => {
  const textRef = useRef<HTMLPreElement>(null);

  const selectText = (): void => {
    const node = textRef.current;
    const selection = document.getSelection();
    if (node === null || selection === null) {
      return;
    }
    const range = document.createRange();
    range.selectNodeContents(node);
    selection.removeAllRanges();
    selection.addRange(range);
  };

  return (
    <Modal onClose={onClose} open title="Не удалось скопировать">
      <p className="mt-0 mb-3 text-subhead wrap-break-word text-bad">{error}</p>
      <p className="mt-0 mb-2 text-subhead text-muted">Выделите текст и скопируйте его вручную.</p>
      <pre
        className="m-0 max-h-56 overflow-auto rounded-md border border-rule bg-wash px-3 py-2 font-mono text-footnote whitespace-pre-wrap text-ink select-text"
        ref={textRef}
      >
        {text}
      </pre>
      <button
        className="bj-press mt-3 min-h-11 rounded-md border border-rule bg-card px-3 text-subhead font-semibold text-ink hover:bg-wash"
        onClick={selectText}
        type="button"
      >
        Выделить текст
      </button>
    </Modal>
  );
};

const writeClipboard = async (text: string): Promise<string | undefined> => {
  try {
    const browser: Partial<Navigator> = navigator;
    const clipboard = browser.clipboard;
    if (typeof clipboard?.writeText !== "function") {
      return "API буфера обмена недоступен";
    }
    await clipboard.writeText(text);
    return undefined;
  } catch (error) {
    const reason =
      error instanceof DOMException
        ? [error.name, error.message].filter(Boolean).join(": ")
        : diagnosticErrorText(error);
    return redactDiagnosticSecrets(reason ?? "Браузер не сообщил причину");
  }
};

const useCopyStatus = (text: string) => {
  type CopyStatus = "copied" | null | { readonly error: string };
  const [status, setStatus] = useState<CopyStatus>(null);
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
    setStatus(null);
    const failure = await writeClipboard(text);
    if (attempt !== attemptRef.current) {
      return;
    }
    setStatus(failure === undefined ? "copied" : { error: failure });
    if (failure === undefined) {
      timerRef.current = setTimeout(() => {
        setStatus(null);
        timerRef.current = null;
      }, 1600);
    }
  };

  return {
    status,
    handleCopy,
    close: () => {
      setStatus(null);
    },
  };
};

const copyAppearance = {
  compact: { icon: 13, button: "size-6", copy: "bj-icon-swap", check: "bj-icon-swap text-ok" },
  regular: { icon: 15, button: "size-8", copy: "bj-icon-swap", check: "bj-icon-swap text-ok" },
  "error-panel": { icon: 14, button: "size-7 hover:text-ink", copy: undefined, check: undefined },
} as const;

const CopyButton = ({
  compact,
  text,
  title = "Скопировать код",
  variant,
}: CopyIconProps): JSX.Element => {
  const { close, handleCopy, status } = useCopyStatus(text);
  const isCopied = status === "copied";
  const label = isCopied ? "Скопировано" : title;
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
          {isCopied ? "Скопировано" : ""}
        </span>
      )}
      {typeof status === "object" && status !== null && (
        <CopyFailure error={status.error} onClose={close} text={text} />
      )}
    </span>
  );
};

/** Keeps feedback tied to the text used in that clipboard attempt. */
export const CopyIcon = (props: CopyIconProps): JSX.Element => (
  <CopyButton key={props.text} {...props} />
);
