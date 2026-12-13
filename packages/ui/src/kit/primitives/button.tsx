import type { ButtonHTMLAttributes, JSX, ReactNode } from "react";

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

export const RetryButton = (props: Pick<ButtonProps, "onClick" | "size">): JSX.Element => (
  <Button {...props} variant="primary">
    <RotateCw className="shrink-0" />
    Повторить
  </Button>
);
