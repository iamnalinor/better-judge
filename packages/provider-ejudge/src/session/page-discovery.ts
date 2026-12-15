import { providerError } from "@better-judge/contract";

import { checkAborted } from "../client/retry-policy.ts";
import { type Availability, AVAILABILITY_TTL_MS, type Phase } from "../legacy/availability.ts";
import { checkDiscoveryError } from "./contest-data.ts";

type Probe = (phase: Phase, signal: AbortSignal) => Promise<Availability>;

// The transport may ignore cancellation or stall while reading the body.
// Limit discovery only. A direct read retains the caller's own deadline.
async function discover(probe: Probe, phase: Phase, signal?: AbortSignal): Promise<Availability> {
  checkAborted(signal);
  const controller = new AbortController();
  const stopped = Promise.withResolvers<never>();
  const stop = () => {
    stopped.reject(providerError({ kind: "timeout", retryable: true }, "page probe timed out"));
    controller.abort();
  };
  const timer = setTimeout(stop, 3000);
  signal?.addEventListener("abort", stop, { once: true });
  try {
    return await Promise.race([probe(phase, controller.signal), stopped.promise]);
  } catch (error) {
    checkAborted(signal);
    checkDiscoveryError(error);
    // A failed probe cannot establish absence. Allow a direct read to report the error.
    return { visible: true, expiresAt: Date.now() + AVAILABILITY_TTL_MS };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", stop);
  }
}

type PageDiscovery = {
  readonly visible: () => boolean;
  readonly beginRead: () => () => void;
  readonly refresh: (probe: Probe, phase: Phase, signal?: AbortSignal) => Promise<void>;
};

export function pageDiscovery(): PageDiscovery {
  let isVisible = false;
  let latest: undefined | { phase: Phase; refreshAt: number };
  let reads = 0;
  return {
    visible: () => isVisible,
    beginRead: () => {
      const current = latest;
      const read = ++reads;
      return () => {
        if (latest !== current || reads !== read) {
          return;
        }
        isVisible = false;
        latest = undefined;
      };
    },
    refresh: async (probe, phase, signal) => {
      if (
        typeof document === "undefined" ||
        (latest !== undefined && latest.phase === phase && Date.now() < latest.refreshAt)
      ) {
        return;
      }
      // Reserve the phase before awaiting either page, including a return to the previous phase.
      const check = { phase, refreshAt: Infinity };
      latest = check;
      try {
        const result = await discover(probe, phase, signal);
        if (latest === check) {
          isVisible = result.visible;
          check.refreshAt = isVisible ? Infinity : result.expiresAt;
        }
      } catch (error) {
        check.refreshAt = 0;
        throw error;
      }
    },
  };
}
