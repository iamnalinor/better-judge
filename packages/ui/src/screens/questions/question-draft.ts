import { useEffect, useState } from "react";

import {
  type ClarificationQuestion,
  type ContestRef,
  problemId,
  type ProblemId,
  type ProviderError,
} from "@better-judge/contract";

import type { Messages } from "../../i18n/messages.ts";

import { localizeDiagnostic } from "../../app/safe-error.ts";
import { workspaceKey } from "../workspace/workspace-storage.ts";
import { attemptState } from "./attempt-lock.ts";
import {
  didUpdateDraftItem,
  editDraftItem,
  readDraftItem,
  subscribeToDraft,
} from "./draft-store.ts";

/** Only the redacted line shown next to the copy button may accompany the draft. */
export type QuestionFailure = {
  readonly hasResponse: boolean;
  readonly summary: string;
  readonly diagnosticKey?: ProviderError["diagnosticKey"];
};

export const formatQuestionFailure = (failure: QuestionFailure, m: Messages): string => {
  const base = failure.summary === "" ? undefined : localizeDiagnostic(failure.summary, m);
  const reason = failure.diagnosticKey === undefined ? undefined : m[failure.diagnosticKey];
  const parts = [base, reason].filter((part): part is string => part !== undefined);
  return parts.length === 0 ? m.noResponse : parts.join(", ");
};

/** One draft for all questions of a contest: another problem or a reload must not lose the text. */
export type QuestionDraft = {
  readonly body: string;
  readonly subject: string;
  /** The problem of the last question, for a form opened outside a problem. */
  readonly problemId?: ProblemId;
  /** The question may have been sent. Only a fresh list can settle it after a lost reply. */
  readonly unresolved?: {
    /** Tells the send that made this mark from a later one with the same text. */
    readonly attempt?: string;
    /** Earliest moment after the provider's search when an empty list may rule the question out. */
    readonly at?: number;
    /** Start of the POST, before the provider looks for a receipt. */
    readonly sentAt?: number;
    /** Questions that were in the list before the sending. */
    readonly before?: readonly string[];
    readonly failure?: QuestionFailure;
  };
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const parseFailure = (value: unknown): QuestionFailure | undefined => {
  if (
    !isRecord(value) ||
    typeof value["hasResponse"] !== "boolean" ||
    typeof value["summary"] !== "string"
  ) {
    return undefined;
  }
  const diagnosticKey =
    value["diagnosticKey"] === "invalidQuestionResponse" ? value["diagnosticKey"] : undefined;
  return {
    hasResponse: value["hasResponse"],
    summary: value["summary"],
    ...(diagnosticKey !== undefined && { diagnosticKey }),
  };
};

const parseUnresolved = (value: unknown): Pick<QuestionDraft, "unresolved"> => {
  if (!isRecord(value)) {
    return {};
  }
  const before = value["before"];
  const failure = parseFailure(value["failure"]);
  const sentAt = value["sentAt"];
  const attempt = value["attempt"];
  return {
    unresolved: {
      ...(typeof attempt === "string" && { attempt }),
      ...(failure !== undefined && { failure }),
      ...(typeof sentAt === "number" && Number.isFinite(new Date(sentAt).getTime()) && { sentAt }),
      ...(typeof value["at"] === "number" && { at: value["at"] }),
      ...(Array.isArray(before) && before.every((id) => typeof id === "string") && { before }),
    },
  };
};

const parseDraft = (value: unknown): QuestionDraft => {
  if (!isRecord(value) || typeof value["body"] !== "string") {
    return EMPTY;
  }
  const { body, problemId: id, subject, unresolved } = value;
  return {
    body,
    subject: typeof subject === "string" ? subject : "",
    ...(typeof id === "string" && { problemId: problemId(id) }),
    ...parseUnresolved(unresolved),
  };
};

const EMPTY: QuestionDraft = { body: "", subject: "" };

export const questionDraftKey = (ref: ContestRef, userId: string): string =>
  workspaceKey("question", ref, userId);

const parseSaved = (saved: null | string): QuestionDraft => {
  try {
    return parseDraft(JSON.parse(saved ?? "null"));
  } catch {
    return EMPTY;
  }
};

export const loadQuestionDraft = (key: string): QuestionDraft => parseSaved(readDraftItem(key));

/** `didUpdateDraftItem` for a parsed draft. */
export const didUpdateQuestionDraft = async (
  key: string,
  update: (current: QuestionDraft) => null | QuestionDraft | undefined,
  options?: { readonly requiresShared?: boolean },
): Promise<boolean> =>
  await didUpdateDraftItem(
    key,
    (saved) => {
      const next = update(parseSaved(saved));
      return next === undefined || next === null ? next : JSON.stringify(next);
    },
    options,
  );

export const withoutMark = ({ unresolved: _unresolved, ...draft }: QuestionDraft): QuestionDraft =>
  draft;

const useDraftChanges = (draftKey: string, setDraft: (draft: QuestionDraft) => void): void => {
  useEffect(
    () =>
      subscribeToDraft(draftKey, () => {
        setDraft(loadQuestionDraft(draftKey));
      }),
    [draftKey, setDraft],
  );
};

export const useQuestionDraft = (key: string): QuestionDraft => {
  const [draft, setDraft] = useState(() => loadQuestionDraft(key));
  useDraftChanges(key, setDraft);
  return draft;
};

/** Recheck the whole attempt, including a possible resend of the same text in another tab. */
export const didResolveQuestionDraft = async (
  key: string,
  expected: QuestionDraft,
  action: "clear" | "resume",
): Promise<boolean> => {
  const { unresolved } = expected;
  if (
    action === "resume" &&
    unresolved?.at === undefined &&
    (await attemptState(key, unresolved?.attempt)) !== "free"
  ) {
    return false;
  }
  return await didUpdateQuestionDraft(key, (current) => {
    if (current.unresolved === undefined || JSON.stringify(current) !== JSON.stringify(expected)) {
      return;
    }
    return action === "clear" ? null : withoutMark(current);
  });
};

/** The question being written. Every change goes to the shared draft of the contest. */
export const useQuestionFields = (
  draftKey: string,
  currentProblemId: ProblemId | undefined,
): {
  readonly change: (part: Partial<ClarificationQuestion>) => void;
  readonly unresolved: QuestionDraft["unresolved"];
  readonly question: ClarificationQuestion;
} => {
  const [draft, setDraft] = useState(() => {
    const saved = loadQuestionDraft(draftKey);
    const problemId =
      saved.unresolved === undefined ? (currentProblemId ?? saved.problemId) : saved.problemId;
    return { ...saved, ...(problemId !== undefined && { problemId }) };
  });
  useDraftChanges(draftKey, setDraft);
  const question: ClarificationQuestion = {
    body: draft.body,
    subject: draft.subject,
    problemId: draft.problemId,
  };
  const change = (part: Partial<ClarificationQuestion>): void => {
    // Another tab may have started sending before its mark reached this form.
    const saved = loadQuestionDraft(draftKey);
    if (saved.unresolved !== undefined) {
      setDraft(saved);
      return;
    }
    const next = { ...question, ...part };
    const { body, problemId, subject = "" } = next;
    const edited = { body, subject, ...(problemId !== undefined && { problemId }) };
    setDraft(edited);
    editDraftItem(draftKey, JSON.stringify(edited));
  };
  return { change, unresolved: draft.unresolved, question };
};
