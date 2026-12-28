import type { AccessMode } from "../domain/access-mode.ts";

type ModeOption = {
  readonly mode: AccessMode;
  readonly title: string;
  readonly description: string;
  readonly accessNote: string;
};

export const MODE_OPTIONS: readonly ModeOption[] = [
  {
    mode: "manual",
    title: "Вручную",
    description: "Нажимаешь на значок расширения, когда нужно",
    accessNote: "Без доступа к другим сайтам",
  },
  {
    mode: "offer",
    title: "Предлагать на любом eJudge",
    description: "На странице контеста появляется кнопка «Открыть в Better Judge»",
    accessNote: "Нужен доступ ко всем сайтам",
  },
  {
    mode: "auto",
    title: "Открывать на любом eJudge",
    description: "Контест сразу открывается в Better Judge",
    accessNote: "Нужен доступ ко всем сайтам",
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
  <svg aria-hidden="true" className="block w-24 flex-none @min-[600px]:w-full" viewBox="0 0 160 90">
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

export const ModeCards = ({
  disabled = false,
  labelledBy,
  name,
  onChange,
  value,
}: {
  readonly disabled?: boolean;
  readonly labelledBy: string;
  readonly name: string;
  readonly onChange: (mode: AccessMode) => void;
  readonly value: AccessMode;
}) => (
  <div
    aria-labelledby={labelledBy}
    className="grid grid-cols-1 gap-2 @min-[600px]:grid-cols-3 @min-[600px]:gap-3"
    role="radiogroup"
  >
    {MODE_OPTIONS.map((option) => {
      const isSelected = value === option.mode;
      return (
        <label
          className={`relative flex cursor-pointer flex-row items-start gap-3 rounded-lg bg-card p-3 transition-shadow @min-[600px]:flex-col ${
            isSelected
              ? "shadow-[inset_0_0_0_2px_var(--ink)]"
              : "shadow-[inset_0_0_0_1px_var(--rule)] hover:shadow-[inset_0_0_0_1px_var(--rule2)]"
          } has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-def ${
            disabled ? "cursor-wait opacity-75" : ""
          }`}
          key={option.mode}
        >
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
          <ModePicture mode={option.mode} />
          <span className="flex flex-1 flex-col gap-1">
            <span className="flex gap-2 text-body font-semibold text-ink">
              <span
                aria-hidden="true"
                className={`mt-0.5 size-4 flex-none rounded-full ${
                  isSelected ? "border-[5px] border-ink" : "border-[1.5px] border-rule2"
                }`}
              />
              {option.title}
            </span>
            <span className="text-footnote text-muted">{option.description}</span>
            <small className="mt-auto pt-1 text-caption text-faint">{option.accessNote}</small>
          </span>
        </label>
      );
    })}
  </div>
);
