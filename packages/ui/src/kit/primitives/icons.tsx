import { type JSX, type ReactNode, type SVGProps, useId } from "react";

export type IconProps = SVGProps<SVGSVGElement> & { readonly size?: number };
type IconComponent = (props: IconProps) => JSX.Element;

const make =
  (body: ReactNode, sw = 2): IconComponent =>
  ({ size = 16, ...rest }: IconProps) => (
    <svg
      aria-hidden="true"
      fill="none"
      height={size}
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={sw}
      viewBox="0 0 24 24"
      width={size}
      {...rest}
    >
      {body}
    </svg>
  );

export const Sun: IconComponent = make(
  <>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2M12 20v2m-7.07-17.07 1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
  </>,
  1.8,
);
export const Moon: IconComponent = make(
  <path d="M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401" />,
  1.8,
);
export const Clock: IconComponent = make(
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" />
  </>,
);
export const Info: IconComponent = make(
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 11v5M12 8h.01" />
  </>,
);
/** Submit: an arrow up out of a tray (sending a file to the judge). */
export const Upload: IconComponent = make(
  <path d="M12 15V4m-5 5 5-5 5 5M5 15v4a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-4" />,
);
/** A question to the jury. */
export const Ask: IconComponent = make(
  <>
    <path d="M7.5 20 3 21l1.2-4.2A9 9 0 1 1 7.5 20Z" />
    <path d="M9.6 9.6a2.5 2.5 0 1 1 3.6 2.3c-.8.4-1.2.8-1.2 1.6M12 16.5v.01" />
  </>,
  1.8,
);
export const Megaphone: IconComponent = make(
  <>
    <path d="M4 10v4a1 1 0 0 0 1 1h3l9 4V5L8 9H5a1 1 0 0 0-1 1Z" />
    <path d="M20 10v4M8 15l1 5h2" />
  </>,
  1.8,
);
export const ChevronDown: IconComponent = make(<path d="m6 9 6 6 6-6" />);
export const ChevronLeft: IconComponent = make(<path d="M15 5l-7 7 7 7" />);
export const ChevronRight: IconComponent = make(<path d="M9 5l7 7-7 7" />);
export const ArrowLeft: IconComponent = make(<path d="m12 19-7-7 7-7M19 12H5" />, 2.1);
export const ArrowRight: IconComponent = make(<path d="M5 12h14m-7-7 7 7-7 7" />, 2.1);
export const Check: IconComponent = make(<path d="M20 6 9 17l-5-5" />, 2.2);
export const Play: IconComponent = make(
  <path d="M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z" />,
);
export const Stop: IconComponent = make(<rect height="14" rx="1.5" width="14" x="5" y="5" />);
export const Clip: IconComponent = make(
  <path d="M21 12.5 12.6 21a5 5 0 0 1-7.1-7.1l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4L15.6 8" />,
);
export const Plus: IconComponent = make(<path d="M12 5v14M5 12h14" />);
export const X: IconComponent = make(<path d="M6 6l12 12M18 6 6 18" />, 2.5);
export const Copy: IconComponent = make(
  <>
    <rect height="14" rx="2" width="14" x="8" y="8" />
    <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
  </>,
);
export const RotateCw: IconComponent = make(
  <>
    <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
    <path d="M21 3v5h-5" />
  </>,
);
export const WifiOff: IconComponent = make(
  <path d="M2 2l20 20M8.5 16.4a5 5 0 0 1 7 0M5 12.9a10 10 0 0 1 5.2-2.7M19 12.9a10 10 0 0 0-2-1.5M2 8.8a15 15 0 0 1 4.2-2.6M22 8.8a15 15 0 0 0-11.3-3.7M12 20h.01" />,
);
export const External: IconComponent = make(
  <>
    <path d="M15 3h6v6M10 14 21 3" />
    <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
  </>,
);
export const PanelClose: IconComponent = make(
  <>
    <rect height="18" rx="2" width="18" x="3" y="3" />
    <path d="M9 3v18m7-6-3-3 3-3" />
  </>,
  1.8,
);
export const PanelOpen: IconComponent = make(
  <>
    <rect height="18" rx="2" width="18" x="3" y="3" />
    <path d="M9 3v18m5-12 3 3-3 3" />
  </>,
  1.8,
);
export const Sliders: IconComponent = make(
  <path d="M4 21v-7m0-4V3m8 18v-9m0-4V3m8 18v-5m0-4V3M1 14h6m2-6h6m2 8h6" />,
  1.8,
);
export const LogOut: IconComponent = make(
  <>
    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
    <path d="m16 17 5-5-5-5" />
    <path d="M21 12H9" />
  </>,
  2.2,
);
export type EyeProps = { readonly size?: number; readonly slashed?: boolean };

export const Eye = ({ size = 16, slashed = false }: EyeProps): JSX.Element => {
  const maskId = useId();
  const slash = "m3 3 18 18";
  return (
    <svg
      aria-hidden="true"
      fill="none"
      height={size}
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
      viewBox="0 0 24 24"
      width={size}
    >
      {slashed && (
        <mask height="24" id={maskId} maskUnits="userSpaceOnUse" width="24" x="0" y="0">
          <rect fill="white" height="24" stroke="none" width="24" />
          <path d={slash} stroke="black" strokeWidth="5" />
        </mask>
      )}
      <g mask={slashed ? `url(#${maskId})` : undefined}>
        <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
        <circle cx="12" cy="12" r="3" />
      </g>
      {slashed && <path d={slash} />}
    </svg>
  );
};
export type SpinnerProps = { readonly size?: number };

export const Spinner = ({ size = 16 }: SpinnerProps): JSX.Element => (
  <svg
    aria-hidden="true"
    className="spin bj-spin"
    fill="none"
    height={size}
    stroke="currentColor"
    strokeWidth="2.5"
    viewBox="0 0 24 24"
    width={size}
  >
    <path d="M12 3a9 9 0 1 0 9 9" strokeLinecap="round" />
  </svg>
);
