import {
  type ClarificationQuestion,
  type ClarsFeature,
  type HttpResponse,
  isDeliveredQuestion,
  isProviderError,
  providerError,
  type ProviderError,
  questionText,
} from "@better-judge/contract";

import { jsonReply } from "../client/ejudge-client.ts";
import { isAbortError } from "../client/retry-policy.ts";
import { withServerMessage } from "../client/server-message.ts";
import { malformed, numericId } from "../client/validation.ts";
import { clarReads, type ClarsContext } from "../legacy/clars.ts";
import { limited, search } from "./receipt-search.ts";

const SUBMIT = "submit-clar";
/** The default `max_clar_size`. The contest can set its own and does not tell it to participants. */
const USUAL_SIZE_LIMIT = 1024;
/** The list keeps 95 bytes of a subject: enough for this many Cyrillic letters after the short name. */
const SUBJECT_LENGTH = 40;

/** The beginning of the question, so that the jury does not see "(no subject)". */
function subjectFromBody(body: string): string {
  const text = body.replaceAll(/\s+/gu, " ").trim();
  if (text.length <= SUBJECT_LENGTH) {
    return text;
  }
  const boundary = new Intl.Segmenter().segment(text).containing(SUBJECT_LENGTH)?.index;
  const cut = text.slice(0, boundary ?? SUBJECT_LENGTH);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > 0 ? cut.slice(0, lastSpace) : cut).toWellFormed()}…`;
}

const subjectOf = ({ body, subject = "" }: ClarificationQuestion): string => {
  const own = subject.replaceAll(/\s+/gu, " ").trim();
  return own === "" ? subjectFromBody(body) : own;
};

const VIEW_CLARS = "142";
const UNREADABLE_RECEIPT = "Не удалось распознать ответ на отправку вопроса";

const isAllowedListPath = (pathname: string, entryPath: string): boolean => {
  if (pathname === "/" || pathname === entryPath) {
    return true;
  }
  // Behind a path-stripping reverse proxy, eJudge can redirect to its unprefixed entry path.
  const offset = entryPath.length - pathname.length;
  return (
    pathname.startsWith("/") &&
    offset > 0 &&
    entryPath.endsWith(pathname) &&
    entryPath[offset] === "/"
  );
};

/**
eJudge redirects to the message list of the same session on the same server. Another page or host
can carry the same query parameters, so scheme, host, path and session must all match.
*/
const isMessageList = (location: string, sessionId: string, base: URL): boolean => {
  const target = URL.parse(location, base);
  if (
    target?.origin !== base.origin ||
    target.username !== "" ||
    target.password !== "" ||
    !isAllowedListPath(target.pathname, base.pathname)
  ) {
    return false;
  }
  const query = target.searchParams;
  return (
    query.getAll("action").join(",") === VIEW_CLARS && query.getAll("SID").join(",") === sessionId
  );
};

/**
With `json=1` eJudge 3.10.3 and 3.14.0 accept a question and print the headers of their redirect as
the body. These headers hold the session tokens, so the text goes nowhere from here.
*/
const isAccepted = (
  text: string,
  status: number,
  expected: { readonly sessionId: string; readonly base: URL },
): boolean => {
  const lines = text.trimEnd().split(/\r?\n/u);
  const [location, ...others] = lines.filter((line) => line.startsWith("Location: "));
  return (
    status === 200 &&
    location !== undefined &&
    others.length === 0 &&
    lines.every((line) => /^(?:Location|Set-Cookie): [^\r\n]*$/u.test(line)) &&
    isMessageList(location.slice("Location: ".length), expected.sessionId, expected.base)
  );
};

async function readReceipt(response: HttpResponse, sessionId: string, base: URL): Promise<void> {
  const text = await response.text();
  if (isAccepted(text, response.status, { sessionId, base })) {
    return;
  }
  try {
    jsonReply(text, response.status, SUBMIT);
    throw malformed();
  } catch (error) {
    throw isProviderError(error)
      ? withServerMessage(error, { text, response, unreadableReason: UNREADABLE_RECEIPT })
      : error;
  }
}

async function send(
  { api, base, credentials }: ClarsContext,
  question: ClarificationQuestion,
  signal?: AbortSignal,
): Promise<void> {
  const params = {
    ...(question.problemId !== undefined && { prob_id: numericId(question.problemId) }),
    subject: subjectOf(question),
    text: questionText(question.body),
  };
  const { SID } = credentials();
  await api.read(
    { action: SUBMIT, params },
    async (response) => {
      await readReceipt(response, SID, base);
    },
    signal,
  );
}

type Lost = { readonly question: ClarificationQuestion; readonly before: ReadonlySet<string> };
type Outcome = "absent" | "found" | "unknown";

/** A question can appear this long after the reply was lost, so only a later look may rule it out. */
const ARRIVAL_MS = 10_000;
const LOOK_PAUSES_MS: readonly number[] = [0, 1000, 2000, 3000, 4000];
/** Leaves time for the last look. */
const SEARCH_LIMIT_MS = 13_000;

/** Compares the questions that appeared since the sending with the lost one. */
async function look(
  reads: ReturnType<typeof clarReads>,
  { before, question }: Lost,
  signal: AbortSignal,
): Promise<Outcome> {
  const { messages } = await reads.list(signal);
  const added = messages.filter(({ id, kind }) => kind === "question" && !before.has(id));
  for (const { id } of added) {
    if (isDeliveredQuestion(await reads.read(id, signal), question)) {
      return "found";
    }
  }
  // Another question from the same minute could be this one with characters that the judge replaced.
  return added.length === 0 ? "absent" : "unknown";
}

/** A rate limit on a recovery read applies to the next list refresh too. */
async function recover(
  context: ClarsContext,
  lost: Lost & { readonly failure: ProviderError },
  signal?: AbortSignal,
): Promise<Outcome> {
  type Step = {
    readonly outcome: Outcome;
    readonly isFinal: boolean;
    readonly failure?: ProviderError;
  };

  const reads = clarReads(context, limited(context.api));
  const { failure } = lost;
  const lostAt = performance.now();
  const result = await search<Step>(
    { outcome: "unknown", isFinal: false, failure },
    {
      attempt: async (active) => {
        const startedAt = performance.now();
        try {
          const outcome = await look(reads, lost, active);
          const isTooEarly = outcome === "absent" && startedAt - lostAt < ARRIVAL_MS;
          return { outcome: isTooEarly ? "unknown" : outcome, isFinal: outcome === "found" };
        } catch (error) {
          if (signal?.aborted === true && isAbortError(error)) {
            throw error;
          }
          return isProviderError(error)
            ? { outcome: "unknown", isFinal: !error.retryable, failure: error }
            : { outcome: "unknown", isFinal: true };
        }
      },
      isSettled: (step) => step.isFinal,
      nextRead: (step) => step.failure?.retryAt,
      pausesMs: LOOK_PAUSES_MS,
      timeLimitMs: SEARCH_LIMIT_MS,
    },
    signal,
  );
  if (result.failure?.retryAt !== undefined) {
    const { retryAt, retryAfterMs } = result.failure;
    Object.assign(failure, { retryAt, retryAfterMs });
  }
  return result.outcome;
}

const notArrived = (failure: ProviderError): ProviderError => {
  const hasResponse =
    (failure.requestDiagnostic?.status ?? failure.httpStatus) !== undefined ||
    failure.code === "redirect";
  const error = providerError(
    { kind: hasResponse ? "protocol" : "offline", retryable: true },
    "question not found",
    failure,
  );
  return Object.assign(error, {
    userMessage: hasResponse
      ? "Сервер вернул ошибку — вопрос не был отправлен. Попробуй ещё раз."
      : "Связь прервалась, и вопрос не дошёл до жюри. Его можно отправить ещё раз.",
  });
};

async function settleUnknownSend(
  context: ClarsContext,
  lost: Lost & { readonly failure: ProviderError },
  signal?: AbortSignal,
): Promise<void> {
  const { failure } = lost;
  let outcome: Outcome;
  try {
    outcome = await recover(context, lost, signal);
  } catch (error) {
    throw isAbortError(error) && !isAbortError(failure.cause)
      ? Object.assign(failure, { cause: error })
      : failure;
  }
  if (outcome !== "found") {
    throw outcome === "absent" ? notArrived(failure) : failure;
  }
}

/** eJudge stores a repeated question as a new one, so nothing here sends it twice. */
export function clarsFeature(context: ClarsContext): ClarsFeature {
  const reads = clarReads(context);
  return {
    ...reads,
    hasSubject: true,
    isLikelyTooLong: (question) => {
      const problem = context.contest().status.problems.find(({ id }) => id === question.problemId);
      const prefix = problem === undefined ? "" : `${problem.shortName}: `;
      const stored = `Subject: ${prefix}${subjectOf(question)}\n\n${questionText(question.body)}\n`;
      return new TextEncoder().encode(stored).length > USUAL_SIZE_LIMIT;
    },
    ask: async (question, signal, beforeSend) => {
      // Without this list a lost question could not be told from an earlier one with the same text.
      const { canAsk, messages } = await reads.list(signal);
      if (!canAsk) {
        throw Object.assign(
          providerError({ kind: "forbidden", retryable: false }, "questions are closed"),
          { userMessage: "Жюри сейчас не принимает вопросы" },
        );
      }
      const before = new Set(messages.map(({ id }) => id));
      await beforeSend?.([...before]);
      try {
        await send(context, question, signal);
      } catch (error) {
        if (!isProviderError(error) || error.kind !== "submitOutcomeUnknown") {
          throw error;
        }
        await settleUnknownSend(context, { question, before, failure: error }, signal);
      }
    },
  };
}
