import type { JSX } from "react";

/** The round check beside an OK verdict; `isFresh` draws the check once with a soft ring. */
export const OkBadge = ({
  isFresh = false,
  isPage = false,
}: {
  readonly isFresh?: boolean;
  readonly isPage?: boolean;
}): JSX.Element => (
  <span
    className={`flex flex-none items-center justify-center rounded-full bg-(--v-ok-bg) text-(--v-ok-fg) ${isPage ? "size-8" : "size-6"} ${isFresh ? "bj-ok-ring bj-check-draw" : ""}`}
  >
    <svg
      aria-hidden="true"
      fill="none"
      height={isPage ? 18 : 14}
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="3"
      viewBox="0 0 24 24"
      width={isPage ? 18 : 14}
    >
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  </span>
);
