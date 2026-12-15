import { type ButtonHTMLAttributes, type JSX, type ReactNode, useEffect, useState } from "react";

import { RotateCw, Spinner } from "./icons.tsx";

export type ButtonVariant = "danger" | "ghost" | "primary" | "secondary";
export type ButtonSize = "icon" | "lg" | "md" | "sm";

export type ButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type"> & {
  readonly variant?: ButtonVariant;
  readonly size?: ButtonSize;
  readonly loading?: boolean;
  readonly type?: "button" | "reset" | "submit";
  readonly children?: ReactNode;
};

const VARIANT_CLASSES: Readonly<Record<ButtonVariant, string>> = {
  primary:
    "border-0 bg-ink text-paper not-disabled:hover:bg-ink-hover disabled:bg-wash disabled:text-muted",
  secondary: "border border-rule bg-card text-ink not-disabled:hover:bg-wash disabled:opacity-60",
  ghost:
    "border-0 bg-transparent text-muted not-disabled:hover:bg-wash not-disabled:hover:text-ink disabled:opacity-60",
  danger: "border border-bad bg-bad-bg text-bad disabled:opacity-60",
};

const SIZE_CLASSES: Readonly<Record<ButtonSize, string>> = {
  sm: "relative hit-44 h-8 gap-1.5 rounded-md px-2.5 text-caption font-semibold",
  md: "relative hit-44 h-10 gap-2 rounded-md px-4 text-subhead font-semibold",
  lg: "h-[46px] gap-2.5 rounded-md px-5 text-subhead font-semibold",
  icon: "relative hit-44 size-10 rounded-lg p-0",
};

const composeButtonClass = (opts: {
  readonly variant: ButtonVariant;
  readonly size: ButtonSize;
  readonly loading: boolean;
  readonly className: string;
}): string =>
  [
    "bj-press inline-flex flex-none items-center justify-center whitespace-nowrap",
    opts.loading ? "cursor-progress" : "",
    VARIANT_CLASSES[opts.variant],
    SIZE_CLASSES[opts.size],
    opts.className,
  ]
    .filter((part) => part.length > 0)
    .join(" ");

/** Classes of a button in its rest state, for a link that leads where a button would. */
export const buttonClassName = (
  variant: ButtonVariant = "secondary",
  size: ButtonSize = "md",
): string =>
  // A host may underline its links; a button has no line under its label.
  `${composeButtonClass({ variant, size, loading: false, className: "" })} no-underline`;

export const Button = ({
  children,
  className = "",
  disabled = false,
  loading = false,
  size = "md",
  type = "button",
  variant = "secondary",
  "aria-busy": ariaBusy,
  ...rest
}: ButtonProps): JSX.Element => (
  <button
    aria-busy={loading || ariaBusy}
    className={composeButtonClass({ variant, size, loading, className })}
    disabled={disabled || loading}
    type={type}
    {...rest}
  >
    {loading && <Spinner />}
    {children}
  </button>
);

const secondsUntil = (retryAt: number): number =>
  Math.max(0, Math.ceil((retryAt - Date.now()) / 1000));

/** Whole seconds left until `retryAt`; stays at zero afterwards. The caller keys its element by `retryAt`. */
export const useRetryCountdown = (retryAt: number | undefined): number => {
  const [seconds, setSeconds] = useState(() => secondsUntil(retryAt ?? 0));
  useEffect(() => {
    if (retryAt === undefined || secondsUntil(retryAt) === 0) {
      return;
    }
    const timer = globalThis.setInterval(() => {
      const left = secondsUntil(retryAt);
      setSeconds(left);
      if (left === 0) {
        globalThis.clearInterval(timer);
      }
    }, 200);
    return () => {
      globalThis.clearInterval(timer);
    };
  }, [retryAt]);
  return seconds;
};

export type RetryButtonProps = Pick<ButtonProps, "onClick" | "size"> & {
  /** When the server allows another attempt. Until then the button counts down and stays disabled. */
  readonly retryAt?: number;
  /** Secondary when the screen offers a more reliable way forward, such as a new sign-in. */
  readonly variant?: ButtonVariant;
};

type RetryActionProps = Pick<ButtonProps, "onClick"> & {
  readonly size: ButtonSize | undefined;
  readonly retryAt: number | undefined;
  readonly variant: ButtonVariant;
};

const RetryAction = ({ onClick, retryAt, size, variant }: RetryActionProps): JSX.Element => {
  const seconds = useRetryCountdown(retryAt);
  return (
    <Button
      disabled={seconds > 0}
      onClick={onClick}
      variant={variant}
      {...(size !== undefined && { size })}
    >
      <RotateCw className="shrink-0" />
      {seconds > 0 ? `Повторить через ${String(seconds)} с` : "Повторить"}
    </Button>
  );
};

export const RetryButton = ({
  onClick,
  retryAt,
  size,
  variant = "primary",
}: RetryButtonProps): JSX.Element => (
  // A new moment mounts a new countdown, so the clock never mixes two waits.
  <RetryAction
    key={retryAt ?? "ready"}
    onClick={onClick}
    retryAt={retryAt}
    size={size}
    variant={variant}
  />
);
