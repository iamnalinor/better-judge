import {
  type InputHTMLAttributes,
  type JSX,
  type ReactNode,
  type Ref,
  useId,
  useRef,
  useState,
} from "react";

import { Eye } from "./icons.tsx";

export type FieldProps = {
  readonly id?: string;
  readonly label: string;
  readonly error?: string;
  readonly errorId?: string;
  readonly hint?: string;
  readonly children: ReactNode;
};

export const Field = ({ children, error, errorId, hint, id, label }: FieldProps): JSX.Element => (
  <div className="flex flex-col gap-1.5">
    <label className="text-footnote font-semibold text-muted" htmlFor={id}>
      {label}
    </label>
    {children}
    {hint !== undefined && error === undefined && (
      <p className="m-0 text-caption text-muted">{hint}</p>
    )}
    {error !== undefined && error.length > 0 && (
      <div className="bj-fade-in text-footnote text-bad" id={errorId} role="alert">
        {error}
      </div>
    )}
  </div>
);

export type TextInputProps = InputHTMLAttributes<HTMLInputElement> & {
  readonly invalid?: boolean;
  readonly ref?: Ref<HTMLInputElement>;
};

export const TextInput = ({
  className = "",
  invalid = false,
  ref,
  ...rest
}: TextInputProps): JSX.Element => {
  const composed = [
    "h-[46px] w-full rounded-md border bg-card px-3.5 text-body text-ink outline-offset-0 transition-opacity disabled:opacity-60",
    invalid ? "border-bad" : "border-rule2",
    className,
  ]
    .filter((part) => part.length > 0)
    .join(" ");

  return <input aria-invalid={invalid || undefined} className={composed} ref={ref} {...rest} />;
};

export type PasswordInputProps = Omit<TextInputProps, "type">;

const PasswordToggle = ({
  disabled,
  isShown,
  onToggle,
}: {
  readonly disabled: boolean;
  readonly isShown: boolean;
  readonly onToggle: () => void;
}): JSX.Element => {
  const label = isShown ? "Скрыть пароль" : "Показать пароль";
  return (
    <button
      aria-label={label}
      aria-pressed={isShown}
      className="bj-hov bj-quiet hit-44 absolute top-1/2 right-1 flex size-8 -translate-y-1/2 items-center justify-center rounded-md border-0 bg-transparent text-muted"
      disabled={disabled}
      onClick={onToggle}
      onMouseDown={(event) => {
        event.preventDefault();
      }}
      title={label}
      type="button"
    >
      <Eye size={17} slashed={isShown} />
    </button>
  );
};

export const PasswordInput = ({
  className = "",
  disabled = false,
  id,
  invalid = false,
  onChange,
  ref,
  value,
  ...rest
}: PasswordInputProps): JSX.Element => {
  const fallbackId = useId();
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const hasValue = typeof value === "string" && value.length > 0;
  const isShown = visible && hasValue;

  return (
    <div className="relative" ref={wrapperRef}>
      <TextInput
        className={`pr-12 ${className}`.trim()}
        disabled={disabled}
        id={id ?? fallbackId}
        invalid={invalid}
        onChange={(event) => {
          if (event.target.value.length === 0) {
            setVisible(false);
          }
          onChange?.(event);
        }}
        type={isShown ? "text" : "password"}
        value={value}
        {...(ref !== undefined && { ref })}
        {...rest}
      />
      {hasValue && (
        <PasswordToggle
          disabled={disabled}
          isShown={isShown}
          onToggle={() => {
            setVisible((prev) => !prev);
            wrapperRef.current?.querySelector("input")?.focus({ preventScroll: true });
          }}
        />
      )}
    </div>
  );
};
