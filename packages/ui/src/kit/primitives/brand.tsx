import type { JSX } from "react";

/** Site gutter width shared by full-width strips and contest lists. */
export const LAYOUT_EDGE = "w-full px-4 sm:px-6";

/** Centered content width shared by runs, run details, and standings. */
export const LAYOUT_PAGE = "mx-auto w-full max-w-[1088px] px-4 sm:px-6";

export const BrandMark = (): JSX.Element => (
  <span
    className="flex size-7 shrink-0 items-center justify-center rounded-[22%] text-white"
    data-logo-mark=""
    style={{ background: "var(--brand-mark)" }}
  >
    <svg aria-hidden="true" className="size-full" viewBox="0 0 32 32">
      <path
        d="M8.5 11.2L14.2 16L8.5 20.8M16.5 21H23.5"
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="3"
      />
    </svg>
  </span>
);

export const BrandWordmark = (): JSX.Element => (
  <>
    <span className="text-thm">better</span>&nbsp;judge
  </>
);
