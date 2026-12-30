import { useQueries } from "@tanstack/react-query";

import type { Clarification, ClarificationList, ContestRef } from "@better-judge/contract";

import { useContestApp } from "../../app/contest-app-provider.tsx";
import { contestQueryKeys } from "../../app/query-keys.ts";
import { readAfterLimit } from "../parts/clars-limit.ts";
import { readInTurn } from "../parts/clars-read-queue.ts";

export type QuestionTexts = {
  readonly texts: ReadonlyMap<string, Clarification>;
  readonly failures: ReadonlyMap<
    string,
    { readonly error: unknown; readonly retry: () => unknown }
  >;
  /** Ids whose text is still on its way. */
  readonly loading: ReadonlySet<string>;
};

/** Reads every message. The judge marks the jury's ones as read, so only the open section does this. */
export const useQuestionTexts = (
  ref: ContestRef,
  userId: string,
  list: ClarificationList,
): QuestionTexts => {
  const app = useContestApp();
  const clarsKey = contestQueryKeys.clars(ref, userId);
  const { messages } = list;
  const scope = { client: app.queryClient, key: clarsKey };
  const results = useQueries({
    queries: messages.map(({ id }) => ({
      queryKey: [...clarsKey, "text", id],
      retryOnMount: false,
      refetchOnReconnect: false,
      // A sent message never changes.
      staleTime: Infinity,
      gcTime: Infinity,
      queryFn: async ({ signal }: { readonly signal: AbortSignal }) => {
        const read = async () =>
          await app.runWithSession(
            ref,
            async (session, sig) => {
              if (session.clars === undefined) {
                throw new Error("Questions are unavailable");
              }
              return await session.clars.read(id, sig);
            },
            { retryOnSessionExpired: true, signal },
          );
        const text = await readInTurn(
          scope,
          signal,
          async () => await readAfterLimit(scope, signal, read),
        );
        app.queryClient.setQueryData<ClarificationList>(clarsKey, (current) =>
          current?.messages.some((message) => message.id === id && message.isUnread) === true
            ? {
                ...current,
                messages: current.messages.map((message) =>
                  message.id === id && message.isUnread ? { ...message, isUnread: false } : message,
                ),
              }
            : undefined,
        );
        return text;
      },
    })),
  });
  const texts = new Map<string, Clarification>();
  const failures = new Map<string, { readonly error: unknown; readonly retry: () => unknown }>();
  const loading = new Set<string>();
  for (const [index, { id }] of messages.entries()) {
    const result = results[index];
    if (result?.data !== undefined) {
      texts.set(id, result.data);
    } else if (result?.isError === true) {
      failures.set(id, { error: result.error, retry: result.refetch });
    } else {
      loading.add(id);
    }
  }
  return { failures, loading, texts };
};
