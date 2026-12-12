import type { ProtocolDepth } from "./models/run.ts";
import type { ContestSession } from "./session.ts";

export type Capabilities = {
  readonly protocolDepth: ProtocolDepth;
  readonly standings: boolean;
  readonly customRun: boolean;
  readonly clars: boolean;
  readonly deadlines: boolean;
  readonly compilerOptions?: boolean;
  readonly variantFilter: boolean;
  readonly runTest: boolean;
};

export const capabilitiesOf = (session: ContestSession): Capabilities => ({
  protocolDepth: session.protocolDepth,
  standings: session.standings !== undefined,
  customRun: session.customRun !== undefined,
  clars: session.clars !== undefined,
  deadlines: session.deadlines !== undefined,
  ...(session.compilerOptions !== undefined && { compilerOptions: true }),
  variantFilter: session.variant !== undefined,
  runTest: session.runTest !== undefined,
});
