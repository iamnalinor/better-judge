import { type CSSProperties, type JSX, type ReactNode, useState } from "react";

import { parseContestPath } from "../../router/paths.ts";
import { loadSplitSizes } from "../../screens/workspace/drafts.ts";
import {
  ContestsSkeleton,
  QuestionsSkeleton,
  RunPageSkeleton,
  RunsSkeleton,
  StandingsSkeleton,
  StatementSkeleton,
} from "./skeletons.tsx";

const BAR = "rounded-md bg-wash motion-safe:animate-pulse";

export const TaskStripSkeleton = (): JSX.Element => (
  <div
    aria-hidden="true"
    className="flex items-center gap-1 rounded-lg border border-rule bg-card px-3 min-[1024px]:hidden"
  >
    <div className="grid h-8 w-full grid-cols-[repeat(auto-fill,minmax(40px,1fr))] gap-x-1 overflow-hidden">
      {Array.from({ length: 24 }, (_, index) => (
        <div className={`h-8 ${BAR}`} key={index} />
      ))}
    </div>
  </div>
);

export const LoginSkeleton = (): JSX.Element => (
  <main className="mx-auto flex w-full max-w-[360px] flex-1 flex-col justify-center px-5 py-12">
    <div className={`h-7 w-40 ${BAR}`} />
    <div className="mt-6 flex flex-col gap-3">
      <div className={`h-10 w-full ${BAR}`} />
      <div className={`h-10 w-full ${BAR}`} />
      <div className={`mt-2 h-10 w-full ${BAR}`} />
    </div>
  </main>
);

type WorkspaceSplitStyle = CSSProperties & {
  readonly "--split-bottom"?: string | undefined;
  readonly "--split-list"?: string | undefined;
  readonly "--split-statement"?: string | undefined;
};

const readWorkspaceSplitStyle = (): WorkspaceSplitStyle => {
  const saved = loadSplitSizes();
  return {
    "--split-bottom": `${saved.bottomH}px`,
    "--split-list": `${saved.listW}px`,
    "--split-statement": `${saved.stmtW}px`,
  };
};

export const WorkspaceSkeleton = ({ children }: { readonly children?: ReactNode }): JSX.Element => {
  const [split] = useState(readWorkspaceSplitStyle);
  return (
    <div className="grid flex-1 gap-2 bg-wash p-2" data-bj-workspace-skeleton="" style={split}>
      <TaskStripSkeleton />
      <div className="hidden rounded-xl border border-rule bg-card min-[1024px]:block min-[1280px]:p-5">
        {[65, 87, 72, 81, 69, 92, 75, 66].map((width) => (
          <div
            className={`mb-6 hidden h-4 min-[1280px]:block ${BAR}`}
            key={width}
            style={{ width: `${width}%` }}
          />
        ))}
      </div>
      <div className="min-w-0 overflow-hidden rounded-xl border border-rule bg-card min-[1024px]:col-start-3">
        <div aria-hidden="true" className="h-11 border-b border-rule" />
        {children ?? <StatementSkeleton />}
      </div>
      <div className="col-start-5 hidden min-[1024px]:grid" data-bj-workspace-skeleton-editor="">
        <div className="rounded-xl border border-rule bg-card p-5">
          <div className={`h-5 w-24 ${BAR}`} />
        </div>
        <div className="row-start-3 rounded-xl border border-rule bg-card" />
      </div>
    </div>
  );
};

export type ContestScreenSkeletonProps = {
  readonly pathname: string;
  readonly basePath?: string;
  readonly hasSavedAccount?: boolean;
};

const skeletonForRoute = (kind: ReturnType<typeof parseContestPath>["kind"]): JSX.Element => {
  switch (kind) {
    case "list": {
      return <ContestsSkeleton />;
    }
    case "standings": {
      return <StandingsSkeleton />;
    }
    case "questions": {
      return <QuestionsSkeleton />;
    }
    case "runs": {
      return <RunsSkeleton />;
    }
    case "run": {
      return <RunPageSkeleton />;
    }
    case "login": {
      return <LoginSkeleton />;
    }
    case "problem":
    case "unknown": {
      return <WorkspaceSkeleton />;
    }
  }
};

/** Selects the matching Better Judge screen skeleton for a route before the screen chunk loads. */
export const ContestScreenSkeleton = ({
  basePath = "",
  hasSavedAccount = true,
  pathname,
}: ContestScreenSkeletonProps): JSX.Element => {
  const route = parseContestPath(pathname, basePath);
  return !hasSavedAccount || route.kind === "login" ? (
    <LoginSkeleton />
  ) : (
    skeletonForRoute(route.kind)
  );
};
