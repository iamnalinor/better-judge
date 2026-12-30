export { hseDeadlineHeaderLabel } from "./hse/deadline-label.ts";
export type { DeadlineStorage } from "./hse/deadline-storage.ts";
export {
  type HomeworkStatus,
  normalizeHomeworkStudentName,
  readHomeworkProblems,
  readHomeworkStatus,
} from "./hse/homework-row.ts";
export {
  createHseAdapter,
  type HseAdapter,
  type HseAdapterOptions,
} from "./hse/hse-adapter.ts";
export type { AdapterLogger, DescribeError, ErrorDescription } from "./hse/page-diagnostic.ts";
export { shortNamesAdapter } from "./short-names.ts";
