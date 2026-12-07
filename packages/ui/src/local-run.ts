export { DiffView, type DiffViewProps } from "./local-run/diff-view.tsx";
export {
  diffLines,
  type DiffRow,
  type DiffRowKind,
  type DiffSegment,
  diffStat,
  type DiffStat,
  diffText,
} from "./local-run/diff.ts";
export {
  buildCustomTest,
  buildSampleTests,
  DEFAULT_LOCAL_LIMITS,
  isLanguageLocallyRunnable,
  LOCAL_RUN_APPROXIMATION_NOTE,
  LOCAL_RUN_UNKNOWN_TOOLCHAIN_NOTE,
} from "./local-run/local-run-model.ts";
export { LocalRunPanel, type LocalRunPanelProps } from "./local-run/local-run-panel.tsx";
export { LocalRunResult, type LocalRunResultProps } from "./local-run/local-run-result.tsx";
