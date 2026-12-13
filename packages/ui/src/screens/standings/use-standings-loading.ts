import { useLayoutEffect, useState } from "react";

const GRACE_MS = 200;
const MINIMUM_SKELETON_MS = 500;

/** One clock for session entry, availability, status, and the table request. */
export const useStandingsLoading = (
  isPending: boolean,
  hasPreviousScreen: boolean,
): { readonly keepPreviousScreen: boolean; readonly holdSkeleton: boolean } => {
  const [phase, setPhase] = useState<"done" | "skeleton" | "waiting">("waiting");

  if (!isPending && phase === "waiting") {
    setPhase("done");
  }

  useLayoutEffect(() => {
    if (!hasPreviousScreen || !isPending || phase !== "waiting") {
      return;
    }
    const timer = setTimeout(() => {
      setPhase("skeleton");
    }, GRACE_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [hasPreviousScreen, isPending, phase]);

  useLayoutEffect(() => {
    if (phase !== "skeleton") {
      return;
    }
    // Give the committed skeleton a paint opportunity before counting its visible time.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const frame = requestAnimationFrame(() => {
      timer = setTimeout(() => {
        setPhase("done");
      }, MINIMUM_SKELETON_MS);
    });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [phase]);

  return {
    keepPreviousScreen: isPending && hasPreviousScreen && phase === "waiting",
    holdSkeleton: phase === "skeleton",
  };
};
