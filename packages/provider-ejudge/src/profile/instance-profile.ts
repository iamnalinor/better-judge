import type { InstanceInfo, RunDetails } from "@better-judge/contract";

type Evidence = "no" | "unknown" | "yes";
export type InstanceProfile = InstanceInfo & {
  readonly contestList: Evidence;
  readonly softDeadlines: Evidence;
  readonly inlineTests: Evidence;
  readonly markdownStatements: Evidence;
  /** Whether the judge uses the standard application/json media type. */
  readonly contentType: Evidence;
};
export type Observe = (
  field: Exclude<keyof InstanceProfile, "instance" | "title">,
  value: Evidence,
) => void;
export function initialProfile(instance: InstanceInfo["instance"]): InstanceProfile {
  return {
    instance,
    contestList: "unknown",
    softDeadlines: "unknown",
    inlineTests: "unknown",
    markdownStatements: "unknown",
    contentType: "unknown",
  };
}

export function inlineEvidence(run: RunDetails): Evidence {
  if (run.protocolDepth !== "testData") {
    return "unknown";
  }
  const inputs = run.tests.flatMap((t) => t.data?.input ?? []);
  if (inputs.some((input) => input.preview !== undefined)) {
    return "yes";
  }
  return inputs.some(
    (input) => input.binary !== true && input.tooLarge !== true && (input.sizeBytes ?? 0) > 0,
  )
    ? "no"
    : "unknown";
}
