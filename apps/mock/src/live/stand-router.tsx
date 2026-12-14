import { type ComponentType, useCallback } from "react";

import type { RouterAdapter, RouterLinkProps } from "@better-judge/ui";

import { reactRouterAdapter } from "@better-judge/ui/react-router";

import { liveTarget, onSelectedStand } from "./target.ts";

const libraryRouter = reactRouterAdapter("");
const LibraryLink = libraryRouter.Link;

/** Every internal link and navigation of the participant app carries the stand query. */
const StandLink: ComponentType<RouterLinkProps> = (props) => (
  <LibraryLink {...props} to={onSelectedStand(props.to)} />
);

const useStandNavigate: RouterAdapter["useNavigate"] = () => {
  const navigate = libraryRouter.useNavigate();
  return useCallback((to, options) => navigate(onSelectedStand(to), options), [navigate]);
};

export const standRouter: RouterAdapter =
  liveTarget === undefined
    ? libraryRouter
    : { ...libraryRouter, Link: StandLink, useNavigate: useStandNavigate };
