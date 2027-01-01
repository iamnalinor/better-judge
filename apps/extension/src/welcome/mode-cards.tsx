import type { ReactNode } from "react";

import type { AccessMode } from "../domain/access-mode.ts";

import { type AppMessages, useAppMessages } from "../messages.ts";

export type ModeRadioProps = {
  readonly checked: boolean;
  readonly className: string;
  readonly disabled: boolean;
  readonly mode: AccessMode;
  readonly name: string;
};

type ModeOption = {
  readonly mode: AccessMode;
  readonly title: string;
  readonly description: string;
  readonly accessNote: string;
};

export const modeOptions = (m: AppMessages): readonly ModeOption[] => [
  {
    mode: "manual",
    title: m.manual,
    description: m.manualDescription,
    accessNote: m.noOtherSites,
  },
  {
    mode: "offer",
    title: m.offerTitle,
    description: m.offerDescription,
    accessNote: m.needsAllSites,
  },
  {
    mode: "auto",
    title: m.autoTitle,
    description: m.autoDescription,
    accessNote: m.needsAllSites,
  },
];

const MiniMark = ({
  size,
  x,
  y,
}: {
  readonly size: number;
  readonly x: number;
  readonly y: number;
}) => (
  <g transform={`translate(${x} ${y}) scale(${size / 32})`}>
    <rect fill="var(--brand-mark)" height="32" rx="7" width="32" />
    <path
      d="M8.5 11.2L14.2 16L8.5 20.8M16.5 21H23.5"
      fill="none"
      stroke="#fff"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="3"
    />
  </g>
);

const BrowserChrome = () => (
  <>
    <rect
      fill="var(--paper)"
      height="89"
      rx="6"
      stroke="var(--rule2)"
      width="159"
      x="0.5"
      y="0.5"
    />
    <path d="M0.5 18.5H159.5" stroke="var(--rule)" />
    <rect fill="var(--wash)" height="7" rx="3.5" width="88" x="22" y="6" />
    <circle cx="10" cy="9.5" fill="var(--rule2)" r="2.5" />
  </>
);

const JudgeSkeleton = () => (
  <g fill="var(--rule)">
    <rect height="5" rx="1" width="46" x="12" y="28" />
    <rect height="4" rx="1" width="92" x="12" y="39" />
    <rect height="4" rx="1" width="92" x="12" y="47" />
    <rect height="4" rx="1" width="70" x="12" y="55" />
  </g>
);

const ModePicture = ({ mode }: { readonly mode: AccessMode }) => (
  <svg
    aria-hidden="true"
    className="block w-24 flex-none @min-[440px]:w-32 @min-[720px]:w-full"
    viewBox="0 0 160 90"
  >
    <BrowserChrome />
    {mode === "manual" && (
      <>
        <JudgeSkeleton />
        <circle cx="142" cy="9.5" fill="var(--brand-mark)" opacity="0.16" r="13" />
        <MiniMark size={13} x={135.5} y={3} />
      </>
    )}
    {mode === "offer" && (
      <>
        <JudgeSkeleton />
        <rect fill="var(--brand-mark)" height="17" rx="5" width="86" x="66" y="66" />
        <MiniMark size={12} x={68} y={68.5} />
        <rect fill="#fff" height="4" rx="2" width="58" x="85" y="72.5" />
      </>
    )}
    {mode === "auto" && (
      <>
        <MiniMark size={9} x={8} y={23} />
        <g fill="var(--rule2)">
          <rect height="4" rx="2" width="26" x="21" y="25.5" />
          <rect height="4" rx="1" width="42" x="8" y="41" />
          <rect height="3" rx="1" width="56" x="8" y="50" />
          <rect height="3" rx="1" width="50" x="8" y="57" />
          <rect height="3" rx="1" width="54" x="8" y="64" />
        </g>
        <rect fill="var(--wash)" height="46" rx="3" width="78" x="74" y="36" />
        <g strokeLinecap="round" strokeWidth="3">
          <path d="M81 45h18" stroke="var(--def)" />
          <path d="M103 45h24M87 53h30" stroke="var(--rule2)" />
          <path d="M87 61h14" stroke="var(--ex)" />
          <path d="M105 61h22M81 69h10" stroke="var(--rule2)" />
        </g>
      </>
    )}
  </svg>
);

type ModeCardsProps = {
  readonly disabled?: boolean;
  readonly labelledBy: string;
  readonly name: string;
  readonly value: AccessMode;
} & (
  | {
      readonly onChange: (mode: AccessMode) => void;
      readonly renderRadio?: never;
    }
  | {
      readonly onChange?: never;
      readonly renderRadio: (props: ModeRadioProps) => ReactNode;
    }
);

export const ModeCards = ({
  disabled = false,
  labelledBy,
  name,
  onChange,
  renderRadio,
  value,
}: ModeCardsProps) => {
  const m = useAppMessages();
  return (
    <div
      aria-labelledby={labelledBy}
      className="grid grid-cols-1 gap-3 @min-[720px]:grid-cols-3 @min-[720px]:gap-4"
      role="radiogroup"
    >
      {modeOptions(m).map((option) => {
        const isSelected = value === option.mode;
        return (
          <label
            className={`relative flex cursor-pointer flex-row items-start gap-3.5 rounded-lg bg-card p-4 transition-shadow @min-[720px]:flex-col @min-[720px]:gap-4 @min-[760px]:p-5 ${
              isSelected
                ? "shadow-[inset_0_0_0_2px_var(--ink)]"
                : "shadow-[inset_0_0_0_1px_var(--rule)] hover:shadow-[inset_0_0_0_1px_var(--rule2)]"
            } has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-def ${
              disabled ? "cursor-wait opacity-75" : ""
            }`}
            key={option.mode}
          >
            {renderRadio === undefined ? (
              <input
                checked={isSelected}
                className="sr-only"
                disabled={disabled}
                name={name}
                onChange={() => {
                  onChange(option.mode);
                }}
                type="radio"
                value={option.mode}
              />
            ) : (
              renderRadio({
                checked: isSelected,
                className: "sr-only",
                disabled,
                mode: option.mode,
                name,
              })
            )}
            <ModePicture mode={option.mode} />
            <span className="flex min-w-0 flex-1 flex-col gap-1.5 self-stretch">
              <span className="text-subhead font-semibold text-balance text-ink">
                {option.title}
              </span>
              <span className="text-footnote text-pretty text-muted">{option.description}</span>
              <small className="mt-auto pt-2 text-caption text-faint">{option.accessNote}</small>
            </span>
          </label>
        );
      })}
    </div>
  );
};
