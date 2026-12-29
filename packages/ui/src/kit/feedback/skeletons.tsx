import type { JSX } from "react";

/* eslint-disable @eslint-react/no-array-index-key -- fixed skeleton rows and columns */
import { useMessages } from "../../i18n/messages.ts";
import { LAYOUT_PAGE as PAGE } from "../primitives/brand.tsx";

const BAR = "rounded-md bg-wash motion-safe:animate-pulse";

export const SkeletonBar = ({ className }: { readonly className: string }): JSX.Element => (
  <span aria-hidden="true" className={`block ${BAR} ${className}`} />
);

export const CONTEST_ROW_COLS =
  "grid grid-cols-[48px_minmax(0,1fr)_auto] md:grid-cols-[56px_minmax(0,1fr)_300px_88px_148px] lg:grid-cols-[72px_minmax(0,1fr)_336px_108px_148px]";

export const ContestProgressSkeleton = ({
  announce = true,
}: {
  readonly announce?: boolean;
}): JSX.Element => {
  const m = useMessages();
  return (
    <>
      <span
        className="col-span-2 col-start-2 row-start-2 mt-2 flex min-h-6 items-center px-3 md:col-span-1 md:col-start-3 md:row-start-1 md:mt-0"
        data-bj-task-skeleton=""
        {...(announce
          ? { "aria-label": m.loadingProblems, role: "status" }
          : { "aria-hidden": true })}
      >
        <span className={`h-2.5 w-full ${BAR}`} />
      </span>
      <span
        aria-hidden="true"
        className="justify-self-end px-3 md:col-start-4 md:row-start-1"
        data-bj-result-skeleton=""
      >
        <span className={`block h-3 w-9 ${BAR}`} />
      </span>
    </>
  );
};

const ContestSkeletonRow = ({ titleWidth }: { readonly titleWidth: string }): JSX.Element => (
  <div
    className={`bj-row pointer-events-none ${CONTEST_ROW_COLS} items-center border-b border-rule py-3 text-subhead md:py-3.5 md:text-body`}
  >
    <span className={`ml-3 h-4 w-6 ${BAR}`} />
    <span className="flex h-lh min-w-0 items-center px-3">
      <span className={`block h-5 max-w-full ${titleWidth} ${BAR}`} />
    </span>
    <ContestProgressSkeleton announce={false} />
    <span className="col-span-2 col-start-2 row-start-3 mt-1.5 flex h-lh items-center px-3 text-footnote md:col-span-1 md:col-start-5 md:row-start-1 md:mt-0 md:justify-self-end md:text-body">
      <span className={`hidden h-3 w-20 md:block ${BAR}`} />
    </span>
  </div>
);

export const ContestsSkeleton = (): JSX.Element => {
  const m = useMessages();
  return (
    <main
      aria-busy="true"
      aria-label={m.loadingContests}
      className={`${PAGE} pt-10 pb-24 sm:pt-14`}
      role="status"
    >
      <div aria-hidden="true" className="mb-8 flex h-lh items-center text-headline">
        <span className={`h-8 w-32 ${BAR}`} />
      </div>
      <section aria-hidden="true">
        <div
          className={`${CONTEST_ROW_COLS} hidden items-center border-b border-[color-mix(in_srgb,var(--ink)_40%,transparent)] text-footnote md:grid`}
        >
          {["w-3.5", "w-12", "w-10", "ml-auto w-14", "ml-auto w-12"].map((width, index) => (
            <span className="flex h-[calc(1lh+1.25rem)] items-center px-3" key={index}>
              <span className={`block h-3 ${width} ${BAR}`} />
            </span>
          ))}
        </div>
        {["w-40", "w-56", "w-24", "w-20"].map((width) => (
          <ContestSkeletonRow key={width} titleWidth={width} />
        ))}
      </section>
    </main>
  );
};

export const RunsSkeleton = (): JSX.Element => {
  const m = useMessages();
  return (
    <main
      aria-busy="true"
      aria-label={m.loadingSubmissions}
      className={`${PAGE} pt-10 pb-24 sm:pt-14`}
      role="status"
    >
      <div className={`mb-6 h-8 w-44 ${BAR}`} />
      <div className="hidden grid-cols-[56px_176px_minmax(0,1fr)_248px_72px_84px] border-b border-rule py-2.5 text-footnote font-semibold text-muted md:grid">
        <span className="px-3">{m.numberSign}</span>
        <span className="px-3">{m.sentAt}</span>
        <span className="px-3">{m.problem}</span>
        <span className="px-3">{m.verdict}</span>
        <span className="px-3 text-right">{m.time}</span>
        <span className="px-3 text-right">{m.memory}</span>
      </div>
      {["58%", "72%", "48%", "65%", "54%", "70%", "60%", "50%"].map((w, i) => (
        <div
          className="grid grid-cols-[44px_minmax(0,1fr)_auto] items-center gap-3 border-b border-rule py-3.5 md:grid-cols-[56px_176px_minmax(0,1fr)_248px_72px_84px]"
          key={i}
        >
          <div className={`mx-1 h-4 w-7 md:mx-3 ${BAR}`} />
          <div className={`hidden h-4 w-28 md:mx-3 md:block ${BAR}`} />
          <div className={`mx-1 h-4 md:mx-3 ${BAR}`} style={{ width: w }} />
          <div className={`mx-1 h-4 w-32 md:mx-3 ${BAR}`} />
          <div className={`ml-auto hidden h-4 w-11 md:mx-3 md:block ${BAR}`} />
          <div className={`ml-auto hidden h-4 w-12 md:mx-3 md:block ${BAR}`} />
        </div>
      ))}
    </main>
  );
};

export const QuestionsSkeleton = (): JSX.Element => {
  const m = useMessages();
  return (
    <main
      aria-busy="true"
      aria-label={m.loadingQuestions}
      className={`${PAGE} pt-10 pb-24 sm:pt-14`}
      role="status"
    >
      <div className={`mt-1 mb-7 h-8 w-36 ${BAR}`} />
      <div className="border-t border-rule">
        {["w-3/4", "w-1/2", "w-2/3"].map((width) => (
          <div
            className="grid gap-x-8 gap-y-3 border-b border-rule py-6 md:grid-cols-[15rem_minmax(0,1fr)]"
            key={width}
          >
            <div className={`h-5 w-40 ${BAR}`} />
            <div className="flex max-w-[680px] flex-col gap-3">
              <div className={`h-4 ${width} ${BAR}`} />
              <div className={`h-16 w-full rounded-lg ${BAR}`} />
            </div>
          </div>
        ))}
      </div>
    </main>
  );
};

export const RunPageSkeleton = (): JSX.Element => {
  const m = useMessages();
  return (
    <main
      aria-busy="true"
      aria-label={m.loadingSubmission}
      className={`${PAGE} pt-4 pb-24 sm:pt-8`}
      role="status"
    >
      <div className={`mt-2 h-4 w-36 ${BAR}`} />
      <div className={`mt-4 mb-6 h-8 w-72 max-w-full ${BAR}`} />
      <div className="flex flex-wrap gap-x-10 gap-y-4 border-t border-rule pt-4">
        {[120, 140, 110, 64, 72].map((w, i) => (
          <div className="flex flex-col gap-1.5" key={i}>
            <div className={`h-3 w-16 ${BAR}`} />
            <div className={`h-4 ${BAR}`} style={{ width: w }} />
          </div>
        ))}
      </div>
      <div className="mt-10 flex flex-col gap-3">
        <div className={`h-5 w-48 ${BAR}`} />
        <div className="overflow-hidden rounded-md border border-rule bg-card">
          {[0, 1, 2, 3].map((i) => (
            <div
              className={`flex items-center gap-4 px-3.5 py-3 ${i < 3 ? "border-b border-rule" : ""}`}
              key={i}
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
          {["38%", "52%", "74%", "62%", "81%", "45%", "68%", "55%", "28%"].map((w, i) => (
            <div className={`h-3.5 ${BAR}`} key={i} style={{ width: w }} />
          ))}
        </div>
      </div>
    </main>
  );
};

export const StandingsSkeleton = (): JSX.Element => {
  const m = useMessages();
  return (
    <main
      aria-busy="true"
      aria-label={m.loadingStandings}
      className={`${PAGE} pt-10 pb-24 sm:pt-14`}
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
          {Array.from({ length: 8 }, (_, j) => (
            <div className={`h-5 w-8 flex-none rounded-[5px] ${BAR}`} key={j} />
          ))}
        </div>
        <div className="flex w-[68px] flex-none justify-end px-3">
          <div className={`h-3.5 w-12 ${BAR}`} />
        </div>
      </div>
      {Array.from({ length: 10 }, (_, i) => (
        <div className="flex items-center gap-3 border-b border-rule py-3.5" key={i}>
          <div className={`mx-3 h-4 w-6 flex-none ${BAR}`} />
          <div className="min-w-0 flex-1 px-3">
            <div className={`h-4 ${BAR}`} style={{ width: `${110 + ((i * 23) % 56)}px` }} />
          </div>
          <div className="hidden flex-none gap-1 px-3 sm:flex">
            {Array.from({ length: 8 }, (_, j) => (
              <div className={`h-6 w-8 flex-none rounded-[5px] ${BAR}`} key={j} />
            ))}
          </div>
          <div className="flex w-[68px] flex-none justify-end px-3">
            <div className={`h-4 w-7 ${BAR}`} />
          </div>
        </div>
      ))}
    </main>
  );
};

export const StatementSkeleton = (): JSX.Element => {
  const m = useMessages();
  return (
    <div
      aria-busy="true"
      aria-label={m.loadingStatement}
      className="flex flex-col gap-4 p-5"
      role="status"
    >
      <div className={`h-6 w-3/4 ${BAR}`} />
      <div className="flex gap-4">
        <div className={`h-3.5 w-20 ${BAR}`} />
        <div className={`h-3.5 w-24 ${BAR}`} />
        <div className={`h-3.5 w-24 ${BAR}`} />
      </div>
      <div className="mt-1 flex flex-col gap-2.5">
        {["100%", "96%", "92%", "64%"].map((w, i) => (
          <div className={`h-4 ${BAR}`} key={i} style={{ width: w }} />
        ))}
      </div>
      <div className={`mt-2 h-4 w-32 ${BAR}`} />
      <div className="flex flex-col gap-2">
        <div className={`h-4 w-full ${BAR}`} />
        <div className={`h-4 w-4/5 ${BAR}`} />
      </div>
      <div className={`mt-2 h-4 w-32 ${BAR}`} />
      <div className="grid grid-cols-2 gap-2">
        <div className={`h-20 ${BAR}`} />
        <div className={`h-20 ${BAR}`} />
      </div>
    </div>
  );
};

export const RunPanelSkeleton = (): JSX.Element => {
  const m = useMessages();
  return (
    <div
      aria-busy="true"
      aria-label={m.loadingSubmission}
      className="flex flex-col gap-4 px-5 py-4"
      role="status"
    >
      <div className={`h-6 w-48 ${BAR}`} />
      <div className={`h-16 w-full ${BAR}`} />
      <div className="flex flex-col gap-2 rounded-md border border-rule p-3">
        {["42%", "78%", "64%", "85%", "51%"].map((w, i) => (
          <div className={`h-3.5 ${BAR}`} key={i} style={{ width: w }} />
        ))}
      </div>
    </div>
  );
};

/* eslint-enable @eslint-react/no-array-index-key -- end of static placeholders */
