import type { ContestStatus } from "@better-judge/contract";

export type Phase = ContestStatus["phase"];
export const AVAILABILITY_TTL_MS = 60_000;
export type Availability = { visible: boolean; expiresAt: number };
type Entry = { phase: Phase; expiresAt: number; visible?: boolean };
export type AvailabilityCache = Map<string, Entry>;

// Each request gets a distinct entry. A late response can only fill its own
// slot, even after a newer request has invalidated or replaced it.
export function beginCheck(cache: AvailabilityCache, key: string, phase: Phase): Entry {
  const now = Date.now();
  for (const [id, entry] of cache) {
    if (entry.expiresAt <= now) {
      cache.delete(id);
    }
  }
  const entry = { phase, expiresAt: now + AVAILABILITY_TTL_MS };
  cache.set(key, entry);
  return entry;
}
