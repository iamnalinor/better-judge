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
const EIGHT_COLS = [0, 1, 2, 3, 4, 5, 6, 7] as const;
const FOUR_TESTS = [0, 1, 2, 3] as const;
const TEN_ROWS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

const CONTEST_COLS = "grid-cols-[56px_minmax(0,1fr)_auto] md:grid-cols-[72px_minmax(0,1fr)_180px]";
const RUN_COLS =
  "grid-cols-[48px_minmax(0,1fr)_auto] md:grid-cols-[64px_176px_minmax(0,1fr)_248px_80px_88px]";

const ContestSectionSkeleton = ({
  rows,
  className = "",
}: {
  readonly rows: readonly string[];
  readonly className?: string;
}): JSX.Element => (
  <section className={className}>
    <div className={`mb-2 h-6 w-24 ${BAR}`} />
    <div className={`${CONTEST_COLS} hidden border-b border-rule2 md:grid`}>
      <div className={`my-2.5 ml-3 h-3.5 w-4 ${BAR}`} />
      <div className={`my-2.5 ml-3 h-3.5 w-20 ${BAR}`} />
      <div className={`my-2.5 mr-3 ml-auto h-3.5 w-20 ${BAR}`} />
    </div>
    {rows.map((widthClass, rowIndex) => (
      <div
        className={`${CONTEST_COLS} grid items-center border-b border-rule py-3 md:py-3.5`}
        // eslint-disable-next-line @eslint-react/no-array-index-key -- fixed static skeleton rows
        key={rowIndex}
      >
        <div className={`mx-3 h-4 w-8 ${BAR}`} />
        <div className="min-w-0 px-3">
          <div className={`h-5 max-w-full ${widthClass} ${BAR}`} />
        </div>
        <div className={`mx-3 ml-auto h-4 w-14 md:w-24 ${BAR}`} />
      </div>
    ))}
  </section>
);

export const ContestsSkeleton = (): JSX.Element => (
  <main
    aria-busy="true"
    aria-label="Загрузка контестов"
    className={`${LAYOUT_PAGE} pt-10 pb-24 sm:pt-14`}
    role="status"
  >
    <div className={`mb-8 h-8 w-44 ${BAR}`} />
    <ContestSectionSkeleton rows={ACTIVE_CONTEST_ROWS} />
    <ContestSectionSkeleton className="mt-12" rows={PAST_CONTEST_ROWS} />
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
    <div
      className={`${RUN_COLS} hidden border-b border-rule2 py-2.5 text-footnote font-semibold text-muted md:grid`}
    >
      <span className="px-3">№</span>
      <span className="px-3">Отправлена</span>
      <span className="px-3">Задача</span>
      <span className="px-3">Вердикт</span>
      <span className="px-3 text-right">Время</span>
      <span className="px-3 text-right">Память</span>
    </div>
    {RUN_ROW_WIDTHS.map((width, rowIndex) => (
      <div
        className={`${RUN_COLS} grid items-center border-b border-rule py-2.5 md:py-0`}
        // eslint-disable-next-line @eslint-react/no-array-index-key -- fixed static skeleton rows
        key={rowIndex}
      >
        <div
          className={`row-span-2 mx-1 h-4 w-7 self-start md:row-span-1 md:mx-3 md:self-center ${BAR}`}
        />
        <div
          className={`col-start-2 row-start-2 mx-1 mt-1 h-3.5 w-24 max-w-full md:row-start-1 md:mx-3 md:my-4 md:h-4 md:w-28 ${BAR}`}
        />
        <div className="col-start-2 row-start-1 min-w-0 px-1 md:col-start-3 md:px-3">
          <div className={`h-4 ${BAR}`} style={{ width }} />
        </div>
        <div
          className={`col-start-3 row-span-2 row-start-1 mx-1 h-4 w-14 md:col-start-4 md:row-span-1 md:mx-3 md:w-32 ${BAR}`}
        />
        <div className={`mr-3 ml-auto hidden h-4 w-11 md:block ${BAR}`} />
        <div className={`mr-3 ml-auto hidden h-4 w-12 md:block ${BAR}`} />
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
