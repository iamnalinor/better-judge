import type { ComponentType, ReactNode } from "react";

export type RouterLinkProps = {
  readonly to: string;
  readonly className?: string;
  readonly title?: string;
  readonly "aria-label"?: string;
  readonly "aria-current"?: "date" | "location" | "page" | "step" | "time" | boolean;
  readonly onClick?: () => void;
  readonly onMouseEnter?: () => void;
  readonly onFocus?: () => void;
  readonly children?: ReactNode;
};

export type NavigateOptions = {
  readonly replace?: boolean;
};

export type NavigateFn = (to: string, options?: NavigateOptions) => Promise<void> | void;

export type RouterLocation = {
  readonly pathname: string;
  readonly search: string;
  readonly hash: string;
};

export type RouterAdapter = {
  readonly Link: ComponentType<RouterLinkProps>;
  readonly useNavigate: () => NavigateFn;
  readonly useLocation: () => RouterLocation;
  readonly basePath: string;
};
