export {
  AccountRestoreError,
  type AccountRestoreErrorProps,
} from "./app/account-restore-gate.tsx";
export {
  computeBackoffDelay,
  type ConnectionEnvironment,
  type ConnectionMonitor,
  type ConnectionMonitorOptions,
  type ConnectionState,
  createConnectionMonitor,
} from "./app/connection-monitor.ts";
export {
  ContestAppProvider,
  type ContestAppProviderProps,
  useAccountUser,
  useActiveUser,
  useCapabilities,
  useConnection,
  useContestApp,
  useContestMutation,
  useDocumentTitle,
  useReauthPrompt,
  useRouterAdapter,
  useSession,
  useSessionUser,
  useToasts,
} from "./app/contest-app-provider.tsx";
export {
  type ContestApp,
  type ContestAppConfig,
  createContestApp,
  type RunWithSessionOptions,
} from "./app/create-contest-app.ts";
export {
  BJ_QUERY_PREFIX,
  contestQueryKeys,
  createDefaultQueryClient,
  NO_RETRY_MUTATION_OPTIONS,
  type RunsQueryKey,
} from "./app/query-keys.ts";
export {
  createReauthCoordinator,
  type OnSessionExpired,
  type ReauthCoordinator,
  type ReauthCoordinatorOptions,
  type ReauthPromptState,
  type SessionExpiredContext,
} from "./app/reauth-coordinator.ts";
export { localizeDiagnostic, type SafeProviderError } from "./app/safe-error.ts";
export {
  createToastStore,
  type ToastAction,
  type ToastInput,
  type ToastItem,
  type ToastStore,
  type ToastTone,
} from "./app/toast-store.ts";
export { type CatalogQueryResult, useCatalogQuery } from "./app/use-catalog-query.ts";
export { CodeEditor, type CodeEditorProps } from "./editor/code-editor.tsx";
export { preloadMonaco } from "./editor/monaco-loader.ts";
export { type Messages, MessagesContext, ru, useMessages } from "./i18n/messages.ts";
export {
  DataCells,
  type DataCellsProps,
  type TestDataCellInput,
} from "./kit/display/data-cells.tsx";
export { FadingText } from "./kit/display/fading-text.tsx";
export { Splitter, type SplitterProps } from "./kit/display/splitter.tsx";
export { Tex, type TexProps } from "./kit/display/tex.tsx";
export {
  hasFailedTest,
  isAcceptedVerdict,
  isTransitionalVerdict,
  VerdictChip,
  type VerdictChipProps,
  type VerdictChipTone,
  verdictInfo,
  type VerdictMeta,
  VerdictText,
  type VerdictTextProps,
} from "./kit/display/verdict.tsx";
export { Empty, type EmptyProps } from "./kit/feedback/empty.tsx";
export {
  ERROR_PAGE_LAYOUT,
  ErrorPanel,
  type ErrorPanelProps,
} from "./kit/feedback/error-panel.tsx";
export { NotFound, type NotFoundProps } from "./kit/feedback/not-found.tsx";
export {
  ContestsSkeleton,
  RunPageSkeleton,
  RunPanelSkeleton,
  RunsSkeleton,
  StandingsSkeleton,
  StatementSkeleton,
} from "./kit/feedback/skeletons.tsx";
export {
  ContestScreenSkeleton,
  type ContestScreenSkeletonProps,
  LoginSkeleton,
  TaskStripSkeleton,
  WorkspaceSkeleton,
} from "./kit/feedback/workspace-skeleton.tsx";
export { CaptchaModal, type CaptchaModalProps } from "./kit/overlays/captcha-modal.tsx";
export { Modal, type ModalProps, type ModalSize } from "./kit/overlays/modal.tsx";
export { ReauthModal, type ReauthModalProps } from "./kit/overlays/reauth-modal.tsx";
export { Toast, Toaster, type ToasterProps, type ToastProps } from "./kit/overlays/toast.tsx";
export { Tip, type TipProps } from "./kit/overlays/tooltip.tsx";
export { BrandMark, BrandWordmark, LAYOUT_EDGE, LAYOUT_PAGE } from "./kit/primitives/brand.tsx";
export {
  Button,
  buttonClassName,
  type ButtonProps,
  type ButtonSize,
  type ButtonVariant,
  RetryButton,
  type RetryButtonProps,
} from "./kit/primitives/button.tsx";
export {
  Field,
  type FieldProps,
  PasswordInput,
  type PasswordInputProps,
  TextInput,
  type TextInputProps,
} from "./kit/primitives/field.tsx";
export {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clip,
  Clock,
  Copy,
  External,
  Eye,
  type EyeProps,
  type IconProps,
  LogOut,
  Moon,
  PanelClose,
  PanelOpen,
  Play,
  Plus,
  Sliders,
  Spinner,
  type SpinnerProps,
  Sun,
  Upload,
  X,
} from "./kit/primitives/icons.tsx";
export {
  IS_MAC,
  Kbd,
  type KbdProps,
  KEY_LABELS,
  keysText,
  SHORTCUTS,
  useKeyboardShortcuts,
} from "./kit/primitives/kbd.tsx";
export { type TabOption, Tabs, type TabsProps } from "./kit/primitives/tabs.tsx";
export {
  buildCustomTest,
  buildSampleTests,
  DEFAULT_LOCAL_LIMITS,
  diffLines,
  type DiffRow,
  type DiffRowKind,
  type DiffSegment,
  diffStat,
  type DiffStat,
  diffText,
  DiffView,
  type DiffViewProps,
  isLanguageLocallyRunnable,
  LocalRunPanel,
  type LocalRunPanelProps,
  LocalRunResult,
  type LocalRunResultProps,
} from "./local-run.ts";
export {
  CONTEST_ROUTE_PATTERNS,
  contestHref,
  joinContestPath,
  normalizeBasePath,
  parseContestPath,
  type ParsedContestRoute,
} from "./router/paths.ts";
export {
  type NavigateFn,
  type NavigateOptions,
  type RouterAdapter,
  type RouterLinkProps,
  type RouterLocation,
} from "./router/router-adapter.ts";
export {
  type AttachmentLoader,
  ContestsView,
  type ContestsViewProps,
  extractAttachmentFile,
  HtmlStatementView,
  type HtmlStatementViewProps,
  LoginView,
  type LoginViewProps,
  ManualContestEntry,
  type ManualContestEntryProps,
  NotFoundView,
  type NotFoundViewProps,
  ProblemWorkspace,
  type ProblemWorkspaceProps,
  QuestionsView,
  type QuestionsViewProps,
  RunDetailView,
  type RunDetailViewProps,
  RunsView,
  type RunsViewProps,
  StandingsView,
  type StandingsViewProps,
  StatementBody,
  type StatementBodyProps,
  type WorkspaceEditorSlotProps,
  type WorkspaceLocalRunSlotProps,
} from "./screens.ts";
export {
  describePageError,
  describeUiError,
  type ErrorCopy,
  errorPanelSummary,
  omitTerminalPeriod,
} from "./screens/parts/error-view.ts";
export { buildQueryHref, sanitizeNextPath } from "./screens/parts/route-params.ts";

export { useContestStatusQuery } from "./screens/parts/session-queries.ts";
export { JuryNotices } from "./screens/questions/jury-notices.tsx";

export { installClassicScrollbarFade } from "./scrollbar-fade.ts";
export {
  AccountMenu,
  type AccountMenuProps,
  BackToContestsLink,
  type BackToContestsLinkProps,
  ConnectionBanner,
  type ConnectionBannerProps,
  ContestNavTabs,
  type ContestNavTabsProps,
  ContestProgressBadge,
  DeadlineBadge,
  type DeadlineBadgeProps,
} from "./widgets.ts";
