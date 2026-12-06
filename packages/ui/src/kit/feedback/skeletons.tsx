import type { JSX } from "react";

import { LAYOUT_PAGE } from "../primitives/brand.tsx";

const BAR = "rounded-md bg-wash motion-safe:animate-pulse";

const ACTIVE_CONTEST_ROWS = ["w-64", "w-52"] as const;
const PAST_CONTEST_ROWS = ["w-56", "w-72", "w-56"] as const;
const RUN_ROW_WIDTHS = ["58%", "72%", "48%", "65%", "54%", "70%", "60%", "50%"] as const;
const META_WIDTHS = [120, 140, 110, 64, 72] as const;
const CODE_LINE_WIDTHS = ["38%", "52%", "74%", "62%", "81%", "45%", "68%", "55%", "28%"] as const;
const STATEMENT_WIDTHS = ["100%", "96%", "92%", "64%"] as const;
const PANEL_LINE_WIDTHS = ["42%", "78%", "64%", "85%", "51%"] as const;
const SEVEN_CHIPS = [0, 1, 2, 3, 4, 5, 6] as const;
const EIGHT_COLS = [0, 1, 2, 3, 4, 5, 6, 7] as const;
const FOUR_TESTS = [0, 1, 2, 3] as const;
const TEN_ROWS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

const ContestRowSkeleton = ({
  showChips,
  widthClass,
}: {
  readonly showChips: boolean;
  readonly widthClass: string;
}): JSX.Element => (
  <div className="flex items-center justify-between gap-4 border-b border-rule py-4">
    <div className="flex min-w-0 flex-1 items-center gap-4">
      <div className={`h-4 w-11 flex-none ${BAR}`} />
      <div className={`h-5 ${widthClass} max-w-full ${BAR}`} />
    </div>
    {showChips && (
      <div className="hidden items-center gap-1 md:flex">
        {SEVEN_CHIPS.map((chipIndex) => (
          <div className={`h-6 w-7 rounded-[5px] ${BAR}`} key={chipIndex} />
        ))}
      </div>
    )}
    <div className={`h-4 w-14 flex-none ${BAR}`} />
    <div className={`hidden h-4 w-24 flex-none md:block ${BAR}`} />
  </div>
);

export const ContestsSkeleton = (): JSX.Element => (
  <main
    aria-busy="true"
    aria-label="Загрузка контестов"
    className={`${LAYOUT_PAGE} pt-10 pb-24 sm:pt-14`}
    role="status"
  >
    <div className={`mb-8 h-8 w-44 ${BAR}`} />
    <div className={`mb-3 h-6 w-20 ${BAR}`} />
    <div className="border-b border-rule pb-2.5">
      <div className={`h-3.5 w-full max-w-[640px] ${BAR}`} />
    </div>
    {ACTIVE_CONTEST_ROWS.map((widthClass, rowIndex) => (
      <ContestRowSkeleton
        // eslint-disable-next-line @eslint-react/no-array-index-key -- fixed static skeleton rows
        key={rowIndex}
        showChips
        widthClass={widthClass}
      />
    ))}
    <div className={`mt-12 mb-3 h-6 w-24 ${BAR}`} />
    {PAST_CONTEST_ROWS.map((widthClass, rowIndex) => (
      <ContestRowSkeleton
        // eslint-disable-next-line @eslint-react/no-array-index-key -- fixed static skeleton rows
        key={rowIndex}
        showChips={false}
        widthClass={widthClass}
      />
    ))}
  </main>
);

export const RunsSkeleton = (): JSX.Element => (
  <main
    aria-busy="true"
    aria-label="Загрузка посылок"
    className={`${LAYOUT_PAGE} pt-10 pb-24 sm:pt-14`}
    role="status"
  >
    <div className={`mb-6 h-8 w-44 ${BAR}`} />
    <div className="hidden grid-cols-[56px_176px_minmax(0,1fr)_248px_72px_84px] border-b border-rule py-2.5 text-footnote font-semibold text-muted md:grid">
      <span className="px-3">№</span>
      <span className="px-3">Отправлена</span>
      <span className="px-3">Задача</span>
      <span className="px-3">Вердикт</span>
      <span className="px-3 text-right">Время</span>
      <span className="px-3 text-right">Память</span>
    </div>
    {RUN_ROW_WIDTHS.map((width, rowIndex) => (
      <div
        className="grid grid-cols-[44px_minmax(0,1fr)_auto] items-center gap-3 border-b border-rule py-3.5 md:grid-cols-[56px_176px_minmax(0,1fr)_248px_72px_84px]"
        // eslint-disable-next-line @eslint-react/no-array-index-key -- fixed static skeleton rows
        key={rowIndex}
      >
        <div className={`mx-1 h-4 w-7 md:mx-3 ${BAR}`} />
        <div className={`hidden h-4 w-28 md:mx-3 md:block ${BAR}`} />
        <div className={`mx-1 h-4 md:mx-3 ${BAR}`} style={{ width }} />
        <div className={`mx-1 h-4 w-32 md:mx-3 ${BAR}`} />
        <div className={`ml-auto hidden h-4 w-11 md:mx-3 md:block ${BAR}`} />
        <div className={`ml-auto hidden h-4 w-12 md:mx-3 md:block ${BAR}`} />
      </div>
    ))}
  </main>
);

export const RunPageSkeleton = (): JSX.Element => (
  <main
    aria-busy="true"
    aria-label="Загрузка посылки"
    className={`${LAYOUT_PAGE} pt-4 pb-24 sm:pt-8`}
    role="status"
  >
    <div className={`mt-2 h-4 w-36 ${BAR}`} />
    <div className={`mt-4 mb-6 h-8 w-72 max-w-full ${BAR}`} />
    <div className="flex flex-wrap gap-x-10 gap-y-4 border-t border-rule pt-4">
      {META_WIDTHS.map((width) => (
        <div className="flex flex-col gap-1.5" key={width}>
          <div className={`h-3 w-16 ${BAR}`} />
          <div className={`h-4 ${BAR}`} style={{ width }} />
        </div>
      ))}
    </div>
    <div className="mt-10 flex flex-col gap-3">
      <div className={`h-5 w-48 ${BAR}`} />
      <div className="overflow-hidden rounded-md border border-rule bg-card">
        {FOUR_TESTS.map((rowIndex) => (
          <div
            className={`flex items-center gap-4 px-3.5 py-3 ${rowIndex < 3 ? "border-b border-rule" : ""}`}
            key={rowIndex}
          >
            <div className={`h-4 w-6 ${BAR}`} />
            <div className={`h-4 w-32 ${BAR}`} />
            <div className="flex-1" />
            <div className={`h-4 w-12 ${BAR}`} />
            <div className={`h-4 w-12 ${BAR}`} />
          </div>
        ))}
      </div>
    </div>
    <div className="mt-10 flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <div className={`h-5 w-16 ${BAR}`} />
        <div className={`h-8 w-44 ${BAR}`} />
      </div>
      <div className="flex flex-col gap-2.5 rounded-md border border-rule bg-card p-4">
        {CODE_LINE_WIDTHS.map((width, rowIndex) => (
          <div
            className={`h-3.5 ${BAR}`}
            // eslint-disable-next-line @eslint-react/no-array-index-key -- fixed static skeleton rows
            key={rowIndex}
            style={{ width }}
          />
        ))}
      </div>
    </div>
  </main>
);

export const StandingsSkeleton = (): JSX.Element => (
  <main
    aria-busy="true"
    aria-label="Загрузка результатов"
    className={`${LAYOUT_PAGE} pt-10 pb-24 sm:pt-14`}
    role="status"
  >
    <div className="mb-6 flex items-baseline justify-between gap-4">
      <div className={`h-8 w-40 ${BAR}`} />
      <div className={`h-4 w-52 ${BAR}`} />
    </div>
    <div className="flex items-center gap-3 border-b border-rule py-3 text-footnote font-semibold text-muted">
      <div className={`mx-3 h-3.5 w-6 flex-none ${BAR}`} />
      <div className="min-w-0 flex-1 px-3">
        <div className={`h-3.5 w-24 ${BAR}`} />
      </div>
      <div className="hidden flex-none gap-1 px-3 sm:flex">
        {EIGHT_COLS.map((colIndex) => (
          <div className={`h-5 w-8 flex-none rounded-[5px] ${BAR}`} key={colIndex} />
        ))}
      </div>
      <div className="flex w-[68px] flex-none justify-end px-3">
        <div className={`h-3.5 w-12 ${BAR}`} />
      </div>
    </div>
    {TEN_ROWS.map((rowIndex) => (
      <div className="flex items-center gap-3 border-b border-rule py-3.5" key={rowIndex}>
        <div className={`mx-3 h-4 w-6 flex-none ${BAR}`} />
        <div className="min-w-0 flex-1 px-3">
          <div className={`h-4 ${BAR}`} style={{ width: `${110 + ((rowIndex * 23) % 56)}px` }} />
        </div>
        <div className="hidden flex-none gap-1 px-3 sm:flex">
          {EIGHT_COLS.map((colIndex) => (
            <div className={`h-6 w-8 flex-none rounded-[5px] ${BAR}`} key={colIndex} />
          ))}
        </div>
        <div className="flex w-[68px] flex-none justify-end px-3">
          <div className={`h-4 w-7 ${BAR}`} />
        </div>
      </div>
    ))}
  </main>
);

export const StatementSkeleton = (): JSX.Element => (
  <div
    aria-busy="true"
    aria-label="Загрузка условия"
    className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto p-5"
    role="status"
  >
    <div className={`h-6 w-3/4 ${BAR}`} />
    <div className="flex gap-4">
      <div className={`h-3.5 w-20 ${BAR}`} />
      <div className={`h-3.5 w-24 ${BAR}`} />
      <div className={`h-3.5 w-24 ${BAR}`} />
    </div>
    <div className="mt-1 flex flex-col gap-2.5">
      {STATEMENT_WIDTHS.map((width, rowIndex) => (
        <div
          className={`h-4 ${BAR}`}
          // eslint-disable-next-line @eslint-react/no-array-index-key -- fixed static skeleton rows
          key={rowIndex}
          style={{ width }}
        />
      ))}
    </div>
    <div className={`mt-2 h-4 w-32 ${BAR}`} />
    <div className="flex flex-col gap-2">
      <div className={`h-4 w-full ${BAR}`} />
      <div className={`h-4 w-4/5 ${BAR}`} />
    </div>
    <div className={`mt-2 h-4 w-32 ${BAR}`} />
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      <div className={`h-20 ${BAR}`} />
      <div className={`h-20 ${BAR}`} />
    </div>
  </div>
);

export const RunPanelSkeleton = (): JSX.Element => (
  <div
    aria-busy="true"
    aria-label="Загрузка посылки"
    className="flex flex-col gap-4 px-5 py-4"
    role="status"
  >
    <div className={`h-6 w-48 ${BAR}`} />
    <div className={`h-16 w-full ${BAR}`} />
    <div className="flex flex-col gap-2 rounded-md border border-rule p-3">
      {PANEL_LINE_WIDTHS.map((width, rowIndex) => (
        <div
          className={`h-3.5 ${BAR}`}
          // eslint-disable-next-line @eslint-react/no-array-index-key -- fixed static skeleton rows
          key={rowIndex}
          style={{ width }}
        />
      ))}
    </div>
  </div>
);
