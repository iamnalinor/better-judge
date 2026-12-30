import { BRAND_MARK_PATH } from "@better-judge/ui/brand-mark";

export const DemoMark = ({ size }: { readonly size: number }) => (
  <svg aria-hidden="true" className="wd-mark" height={size} viewBox="0 0 32 32" width={size}>
    <rect fill="var(--brand-mark)" height="32" rx="7" width="32" />
    <path
      d={BRAND_MARK_PATH}
      fill="none"
      stroke="#fff"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="3"
    />
  </svg>
);

export const CrossIcon = () => (
  <svg aria-hidden="true" height="14" viewBox="0 0 14 14" width="14">
    <path
      d="M3 3l8 8M11 3l-8 8"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeWidth="1.7"
    />
  </svg>
);
