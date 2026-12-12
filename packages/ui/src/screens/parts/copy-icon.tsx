import { type JSX, useEffect, useRef, useState } from "react";

import { Check, Copy, X } from "../../kit/primitives/icons.tsx";

export type CopyIconProps = {
  readonly text: string;
  readonly title?: string;
  readonly compact?: boolean;
};

const resolveCopyError = (error: unknown): string =>
  error instanceof DOMException && error.name === "NotAllowedError"
    ? "Доступ к буферу запрещён"
    : "Не удалось скопировать";

const copyGlyphKey = (state: "copied" | null | { readonly error: string }): string => {
  if (state === null) {
    return "idle";
  }
  return state === "copied" ? "copied" : "failed";
};

const CopyGlyph = ({
  errorText,
  iconSize,
  isCopied,
}: {
  readonly isCopied: boolean;
  readonly errorText: null | string;
  readonly iconSize: number;
}): JSX.Element => {
  if (isCopied) {
    return <Check className="bj-icon-swap text-ok" size={iconSize} />;
  }
  if (errorText !== null) {
    return <X className="bj-icon-swap text-bad" size={iconSize} />;
  }
  return <Copy className="bj-icon-swap" size={iconSize} />;
};

/** Icon-only copy button with temporary visual feedback. */
export const CopyIcon = ({
  compact = false,
  text,
  title = "Скопировать код",
}: CopyIconProps): JSX.Element => {
  type CopyState = "copied" | null | { readonly error: string };
  const [status, setStatus] = useState<CopyState>(null);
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

  const errorText = typeof status === "object" && status !== null ? status.error : null;
  const label = status === "copied" ? "Скопировано" : (errorText ?? title);
  const iconSize = compact ? 13 : 15;

  const handleCopy = async (): Promise<void> => {
    const id = attemptRef.current + 1;
    attemptRef.current = id;
    let failure: null | string = null;
    try {
      await navigator.clipboard.writeText(text);
    } catch (error) {
      failure = resolveCopyError(error);
    }
    if (id !== attemptRef.current) {
      return;
    }
    setStatus(failure === null ? "copied" : { error: failure });
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
    }
    timerRef.current = setTimeout(
      () => {
        setStatus(null);
        timerRef.current = null;
      },
      failure === null ? 1600 : 4000,
    );
  };

  return (
    <span className="relative flex">
      <button
        aria-label={label}
        className={`bj-press hit-44 relative flex items-center justify-center rounded-md border-0 bg-transparent text-muted not-disabled:hover:bg-wash ${compact ? "size-6" : "size-8"}`}
        onClick={() => {
          void handleCopy();
        }}
        title={label}
        type="button"
      >
        <span className="flex" key={copyGlyphKey(status)}>
          <CopyGlyph errorText={errorText} iconSize={iconSize} isCopied={status === "copied"} />
        </span>
      </button>
      {errorText !== null && (
        <span
          className="bj-pop pointer-events-none absolute top-full right-0 z-10 mt-1 w-max max-w-[200px] rounded-md border border-rule bg-card px-2 py-1 text-caption text-bad shadow-[0_8px_24px_rgb(0_0_0/0.14)]"
          data-open=""
          role="status"
        >
          {errorText}
        </span>
      )}
    </span>
  );
};
