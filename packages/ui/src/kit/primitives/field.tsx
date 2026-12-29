import {
  type InputHTMLAttributes,
  type JSX,
  type ReactNode,
  type Ref,
  type RefObject,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";

import { useMessages } from "../../i18n/messages.ts";
import { Eye } from "./icons.tsx";

export type FieldProps = {
  /** The id of the input or another labelable control. */
  readonly id: string;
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
    {hint !== undefined && (error === undefined || error.length === 0) && (
      <p className="m-0 text-caption text-muted" id={`${id}-hint`}>
        {hint}
      </p>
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
  const m = useMessages();
  const label = isShown ? m.hidePassword : m.showPassword;
  return (
    <button
      aria-label={label}
      aria-pressed={isShown}
      className="hit-44 absolute top-1/2 right-1 flex size-8 -translate-y-1/2 items-center justify-center rounded-md border-0 bg-transparent text-muted not-disabled:hover:bg-wash not-disabled:hover:text-ink"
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

const hasPasswordValue = (value: PasswordInputProps["value"]): boolean =>
  value !== undefined && String(value).length > 0;

const optionalValueProps = (
  value: PasswordInputProps["value"],
): { readonly value?: PasswordInputProps["value"] } => (value === undefined ? {} : { value });

const usePasswordVisibility = (
  wrapperRef: RefObject<HTMLDivElement | null>,
  value: PasswordInputProps["value"],
  defaultValue: PasswordInputProps["defaultValue"],
): {
  readonly hasValue: boolean;
  readonly isShown: boolean;
  readonly syncFromText: (text: string) => void;
  readonly toggle: (input: HTMLInputElement | null | undefined) => void;
} => {
  const [visible, setVisible] = useState(false);
  const [hasUncontrolledValue, setHasUncontrolledValue] = useState(() =>
    hasPasswordValue(defaultValue),
  );
  const isControlled = value !== undefined;
  const hasValue = isControlled ? hasPasswordValue(value) : hasUncontrolledValue;

  if (visible && !hasValue) {
    setVisible(false);
  }

  useEffect(() => {
    const input = wrapperRef.current?.querySelector("input");
    const form = input?.form;
    if (form === undefined || form === null || input === undefined || input === null) {
      return;
    }
    const reset = (event: Event): void => {
      // Read the input after the browser has applied its default value.
      queueMicrotask(() => {
        if (event.defaultPrevented || !input.isConnected) {
          return;
        }
        setVisible(false);
        if (!isControlled) {
          setHasUncontrolledValue(input.value.length > 0);
        }
      });
    };
    form.addEventListener("reset", reset);
    return () => {
      form.removeEventListener("reset", reset);
    };
  }, [isControlled, wrapperRef]);

  return {
    hasValue,
    isShown: visible && hasValue,
    syncFromText: (text) => {
      const hasText = text.length > 0;
      if (!isControlled) {
        setHasUncontrolledValue(hasText);
      }
      if (!hasText) {
        setVisible(false);
      }
    },
    toggle: (input) => {
      if (!isControlled && input?.value.length === 0) {
        setHasUncontrolledValue(false);
        setVisible(false);
        return;
      }
      setVisible((prev) => !prev);
      input?.focus({ preventScroll: true });
    },
  };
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
  const { hasValue, isShown, syncFromText, toggle } = usePasswordVisibility(
    wrapperRef,
    value,
    rest.defaultValue,
  );

  return (
    <div className="relative" ref={wrapperRef}>
      <TextInput
        className={`pr-12 ${className}`.trim()}
        disabled={disabled}
        id={id ?? fallbackId}
        invalid={invalid}
        onChange={(event) => {
          syncFromText(event.target.value);
          onChange?.(event);
        }}
        type={isShown ? "text" : "password"}
        {...optionalValueProps(value)}
        {...(ref !== undefined && { ref })}
        {...rest}
      />
      {hasValue && (
        <PasswordToggle
          disabled={disabled}
          isShown={isShown}
          onToggle={() => {
            toggle(wrapperRef.current?.querySelector("input"));
          }}
        />
      )}
    </div>
  );
};
