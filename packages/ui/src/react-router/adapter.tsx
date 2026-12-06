import type { JSX } from "react";

import { Link as ReactRouterLink, useLocation, useNavigate } from "react-router";

import type {
  NavigateFn,
  RouterAdapter,
  RouterLinkProps,
  RouterLocation,
} from "../router/router-adapter.ts";

import { normalizeBasePath } from "../router/paths.ts";

const AdapterLink = ({
  "aria-current": ariaCurrent,
  "aria-label": ariaLabel,
  children,
  className,
  onClick,
  onFocus,
  onMouseEnter,
  title,
  to,
}: RouterLinkProps): JSX.Element => (
  <ReactRouterLink
    aria-current={ariaCurrent}
    aria-label={ariaLabel}
    className={className}
    onClick={onClick}
    onFocus={onFocus}
    onMouseEnter={onMouseEnter}
    title={title}
    to={to}
  >
    {children}
  </ReactRouterLink>
);

const useReactRouterNavigate = (): NavigateFn => {
  const navigate = useNavigate();
  return (to, options) => navigate(to, options);
};

const useReactRouterLocation = (): RouterLocation => {
  const location = useLocation();
  return {
    pathname: location.pathname,
    search: location.search,
    hash: location.hash,
  };
};

/** Builds a RouterAdapter backed by react-router. */
export const reactRouterAdapter = (basePath = ""): RouterAdapter => ({
  Link: AdapterLink,
  useNavigate: useReactRouterNavigate,
  useLocation: useReactRouterLocation,
  basePath: normalizeBasePath(basePath),
});
